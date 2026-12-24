"""Auction lifecycle state machine services.

Allowed transitions:
    DRAFT      -> UPCOMING (publish), CANCELLED
    UPCOMING   -> LIVE (scheduled start), UNSOLD (ended before starting), CANCELLED
    LIVE       -> COMPLETED | UNSOLD (finalization), CANCELLED
    COMPLETED, UNSOLD, CANCELLED -> terminal (no transitions)

Every transition locks the auction row, records an audit log and publishes
realtime events only after the transaction commits.
"""
import logging
from datetime import timedelta

from django.conf import settings
from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from apps.audit.services.logging import log_action
from apps.auctions.models import Auction, AuctionParticipant, AuctionResult
from apps.auctions.services import events
from common.exceptions import DomainError, InvalidTransition
from common.realtime import broadcast_auction

logger = logging.getLogger(__name__)

ALLOWED_TRANSITIONS = {
    Auction.Status.DRAFT: {Auction.Status.UPCOMING, Auction.Status.CANCELLED},
    Auction.Status.UPCOMING: {Auction.Status.LIVE, Auction.Status.UNSOLD, Auction.Status.CANCELLED},
    Auction.Status.LIVE: {Auction.Status.COMPLETED, Auction.Status.UNSOLD, Auction.Status.CANCELLED},
    Auction.Status.COMPLETED: set(),
    Auction.Status.UNSOLD: set(),
    Auction.Status.CANCELLED: set(),
}


def _schedule_task(task_path, auction_id, eta):
    """Best-effort timer scheduling. Periodic recovery scans are the safety net."""
    try:
        from django.utils.module_loading import import_string

        task = import_string(task_path)
        task.apply_async(args=[str(auction_id)], eta=eta)
    except Exception:  # pragma: no cover - broker outage
        logger.exception("Could not schedule %s for auction %s", task_path, auction_id)


def schedule_timers(auction):
    from apps.auctions import tasks

    _schedule_task("apps.auctions.tasks.start_auction_task", auction.id, auction.start_at)
    _schedule_task("apps.auctions.tasks.close_auction_task", auction.id, auction.effective_end_at)


def validate_for_publish(auction, now=None):
    now = now or timezone.now()
    errors = {}
    if auction.vehicle.is_archived:
        errors["vehicle"] = "Archived vehicles cannot be published in an auction."
    if auction.end_at <= now:
        errors["end_at"] = "End time must be in the future."
    if auction.end_at <= auction.start_at:
        errors["end_at"] = "End time must be after start time."
    if auction.starting_price <= 0:
        errors["starting_price"] = "Starting price must be greater than zero."
    if auction.minimum_increment <= 0:
        errors["minimum_increment"] = "Minimum bid increment must be greater than zero."
    if auction.reserve_price is not None and auction.reserve_price < auction.starting_price:
        errors["reserve_price"] = "Reserve price cannot be lower than the starting price."
    if auction.extension_seconds <= 0:
        errors["extension_seconds"] = "Extension duration must be greater than zero."
    if errors:
        raise DomainError(
            "Auction cannot be published with the current settings.",
            code="AUCTION_NOT_PUBLISHABLE",
            status_code=400,
            details=errors,
        )


@transaction.atomic
def publish_auction(auction_id, actor):
    auction = Auction.objects.select_for_update().select_related("vehicle").get(pk=auction_id)
    if auction.status != Auction.Status.DRAFT:
        raise InvalidTransition("Only draft auctions can be published.", code="INVALID_TRANSITION", status_code=409)
    now = timezone.now()
    validate_for_publish(auction, now)
    before = {"status": auction.status}
    if not auction.title:
        auction.title = auction.vehicle.display_title
    auction.status = Auction.Status.UPCOMING
    auction.published_at = now
    auction.effective_end_at = auction.end_at
    auction.save(update_fields=["status", "published_at", "effective_end_at", "title", "updated_at"])
    log_action(
        actor=actor,
        action="AUCTION_PUBLISHED",
        entity_type="Auction",
        entity_id=auction.id,
        before=before,
        after={"status": auction.status, "start_at": auction.start_at, "end_at": auction.end_at},
    )
    transaction.on_commit(lambda: schedule_timers(auction))
    return auction


def _notify_started(auction):
    from apps.notifications.models import Notification
    from apps.notifications.services.dispatch import create_notification
    from apps.watchlist.models import WatchlistItem

    user_ids = set(
        AuctionParticipant.objects.filter(auction=auction).values_list("user_id", flat=True)
    ) | set(WatchlistItem.objects.filter(auction=auction).values_list("user_id", flat=True))
    if not user_ids:
        return
    from django.contrib.auth import get_user_model

    users = get_user_model().objects.filter(id__in=user_ids, is_active=True)
    for user in users:
        create_notification(
            user=user,
            type=Notification.Type.AUCTION_STARTED,
            title="Auction is now live",
            message=f"Bidding is open for {auction.title}. Place your bid now.",
            auction=auction,
        )


def start_auction_locked(auction, now=None):
    """Transition a locked UPCOMING auction to LIVE if it is due. Returns True if changed."""
    now = now or timezone.now()
    if auction.status != Auction.Status.UPCOMING:
        return False
    if now < auction.start_at:
        return False
    if now >= auction.effective_end_at:
        return False
    if Auction.Status.LIVE not in ALLOWED_TRANSITIONS.get(auction.status, set()):
        return False
    auction.status = Auction.Status.LIVE
    auction.save(update_fields=["status", "updated_at"])
    log_action(
        actor=None,
        action="AUCTION_STARTED",
        entity_type="Auction",
        entity_id=auction.id,
        before={"status": Auction.Status.UPCOMING},
        after={"status": Auction.Status.LIVE},
    )
    auction_id = auction.id
    payload = events.auction_started_payload(auction)

    def after_commit():
        broadcast_auction(auction_id, payload)
        _notify_started(auction)
        _schedule_task("apps.auctions.tasks.close_auction_task", auction_id, auction.effective_end_at)

    transaction.on_commit(after_commit)
    return True


@transaction.atomic
def start_auction(auction_id):
    auction = Auction.objects.select_for_update().get(pk=auction_id)
    return start_auction_locked(auction)


@transaction.atomic
def cancel_auction(auction_id, *, actor, reason):
    if not reason or not str(reason).strip():
        raise DomainError("A reason is required to cancel an auction.", code="REASON_REQUIRED", status_code=400)
    reason = str(reason).strip()[:500]
    auction = Auction.objects.select_for_update().select_related("vehicle").get(pk=auction_id)
    if auction.status in Auction.ENDED_STATUSES:
        raise InvalidTransition(
            "This auction has already ended and cannot be cancelled.",
            code="AUCTION_ALREADY_ENDED",
            status_code=409,
        )
    now = timezone.now()
    before = {"status": auction.status}
    auction.status = Auction.Status.CANCELLED
    auction.closed_at = now
    auction.save(update_fields=["status", "closed_at", "updated_at"])
    AuctionResult.objects.get_or_create(
        auction=auction,
        defaults={
            "winner": None,
            "winning_bid": None,
            "final_amount": None,
            "result_status": AuctionResult.ResultStatus.CANCELLED,
            "finalized_at": now,
            "finalization_reason": reason,
        },
    )
    log_action(
        actor=actor,
        action="AUCTION_CANCELLED",
        entity_type="Auction",
        entity_id=auction.id,
        reason=reason,
        before=before,
        after={"status": auction.status},
    )

    from apps.bidding.models import Bid
    from apps.notifications.models import Notification
    from apps.notifications.services.dispatch import create_notification

    bidder_ids = set(Bid.objects.filter(auction=auction).values_list("bidder_id", flat=True))
    participant_ids = set(AuctionParticipant.objects.filter(auction=auction).values_list("user_id", flat=True))
    user_ids = bidder_ids | participant_ids
    if user_ids:
        from django.contrib.auth import get_user_model

        for user in get_user_model().objects.filter(id__in=user_ids, is_active=True):
            create_notification(
                user=user,
                type=Notification.Type.AUCTION_CANCELLED,
                title="Auction cancelled",
                message=f"The auction for {auction.title} was cancelled. Reason: {reason}",
                auction=auction,
            )
    payload = events.auction_cancelled_payload(auction, reason)
    transaction.on_commit(lambda: broadcast_auction(auction.id, payload))
    return auction


@transaction.atomic
def close_auction(auction_id, *, actor=None, reason="SCHEDULED", force=False):
    """Idempotently finalize an auction. See bidding.services.close_auction wrapper."""
    from apps.bidding.services.close_auction import finalize_auction_locked

    auction = Auction.objects.select_for_update().select_related("vehicle").get(pk=auction_id)
    return finalize_auction_locked(auction, actor=actor, reason=reason, force=force)


def process_due_auctions(now=None):
    """Periodic recovery scan: start due auctions and close overdue ones.

    Idempotent and safe to run repeatedly from Celery Beat or a management command.
    """
    now = now or timezone.now()
    started = 0
    closed = 0
    due_start = list(
        Auction.objects.filter(
            status=Auction.Status.UPCOMING,
            published_at__isnull=False,
            start_at__lte=now,
            effective_end_at__gt=now,
        )
        .order_by("start_at")
        .values_list("id", flat=True)[:200]
    )
    for auction_id in due_start:
        try:
            if start_auction(auction_id):
                started += 1
        except Exception:  # pragma: no cover
            logger.exception("Failed starting due auction %s", auction_id)

    due_close = list(
        Auction.objects.filter(
            Q(status=Auction.Status.LIVE) | Q(status=Auction.Status.UPCOMING, published_at__isnull=False),
            effective_end_at__lte=now,
        )
        .order_by("effective_end_at")
        .values_list("id", flat=True)[:200]
    )
    for auction_id in due_close:
        try:
            auction, created = close_auction(auction_id, reason="SCHEDULED")
            if created:
                closed += 1
        except Exception:  # pragma: no cover
            logger.exception("Failed closing due auction %s", auction_id)
    return {"started": started, "closed": closed}


def send_start_reminders(now=None):
    now = now or timezone.now()
    window_end = now + timedelta(minutes=settings.AUCTION_START_REMINDER_MINUTES)
    sent = 0
    candidates = list(
        Auction.objects.filter(
            status=Auction.Status.UPCOMING,
            published_at__isnull=False,
            start_reminder_sent_at__isnull=True,
            start_at__gt=now,
            start_at__lte=window_end,
        ).values_list("id", flat=True)[:200]
    )
    from apps.notifications.models import Notification
    from apps.notifications.services.dispatch import create_notification
    from apps.watchlist.models import WatchlistItem

    for auction_id in candidates:
        with transaction.atomic():
            auction = Auction.objects.select_for_update().filter(pk=auction_id, start_reminder_sent_at__isnull=True).first()
            if auction is None:
                continue
            auction.start_reminder_sent_at = now
            auction.save(update_fields=["start_reminder_sent_at", "updated_at"])
            sent += 1
            user_ids = set(
                AuctionParticipant.objects.filter(auction=auction).values_list("user_id", flat=True)
            ) | set(WatchlistItem.objects.filter(auction=auction).values_list("user_id", flat=True))
            if user_ids:
                from django.contrib.auth import get_user_model

                for user in get_user_model().objects.filter(id__in=user_ids, is_active=True):
                    create_notification(
                        user=user,
                        type=Notification.Type.AUCTION_STARTING_SOON,
                        title="Auction starting soon",
                        message=f"{auction.title} starts at {auction.start_at:%Y-%m-%d %H:%M} UTC.",
                        auction=auction,
                    )
    return sent
