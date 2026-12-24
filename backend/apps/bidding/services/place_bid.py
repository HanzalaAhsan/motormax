"""Server-authoritative bid placement engine.

The browser is never trusted for price, minimum bid, countdown or auction
state. Every bid is validated against the latest committed state inside a
PostgreSQL transaction that holds a row lock on the auction.
"""
import logging
from dataclasses import dataclass
from datetime import timedelta
from decimal import Decimal
from uuid import UUID

from django.db import IntegrityError, transaction
from django.utils import timezone

from apps.audit.services.logging import log_action
from apps.auctions.models import Auction
from apps.auctions.services import events
from apps.auctions.services.lifecycle import start_auction_locked
from apps.bidding.models import Bid
from apps.notifications.models import Notification
from apps.notifications.services.dispatch import create_notification
from common.exceptions import BidRejected
from common.realtime import broadcast_auction, broadcast_user
from common.utilities import bidder_display_name, parse_money
from common.utilities import MoneyError

logger = logging.getLogger(__name__)


@dataclass
class BidOutcome:
    bid: Bid
    auction: Auction
    idempotent_replay: bool = False
    extended: bool = False
    started: bool = False


def assert_bidder_eligible(user):
    if user is None or not getattr(user, "is_authenticated", False):
        raise BidRejected("Authentication is required to bid.", code="AUTHENTICATION_REQUIRED", status_code=401)
    if not user.is_active or getattr(user, "suspended_at", None) is not None:
        raise BidRejected(
            "Your account is suspended and cannot place bids.", code="ACCOUNT_SUSPENDED", status_code=403
        )
    if not getattr(user, "is_email_verified", False):
        raise BidRejected(
            "Please verify your email address before bidding.", code="EMAIL_NOT_VERIFIED", status_code=403
        )


def normalize_idempotency_key(key):
    if key is None:
        return None
    key = str(key).strip()
    if not key:
        return None
    if len(key) > 100:
        raise BidRejected("Idempotency key is too long.", code="INVALID_IDEMPOTENCY_KEY", status_code=400)
    allowed = set("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_.:")
    if any(ch not in allowed for ch in key):
        raise BidRejected(
            "Idempotency key may only contain letters, digits, '-', '_', '.' and ':'.",
            code="INVALID_IDEMPOTENCY_KEY",
            status_code=400,
        )
    return key


def minimum_next_bid_for(auction, highest_bid):
    if highest_bid is None:
        return auction.starting_price
    return highest_bid.amount + auction.minimum_increment


def parse_bid_amount(raw_amount):
    try:
        amount = parse_money(raw_amount)
    except MoneyError as exc:
        raise BidRejected(str(exc), code="INVALID_AMOUNT", status_code=400)
    if amount <= 0:
        raise BidRejected("Bid amount must be greater than zero.", code="INVALID_AMOUNT", status_code=400)
    return amount


def place_bid(*, user, auction_id, amount, idempotency_key=None):
    """Place a bid atomically.

    Order of operations (matches the specification):
    1. eligibility check, 2. parse amount, 3. transaction + row lock,
    4. idempotency lookup, 5. re-check state and server time, 6. read latest
    accepted bid, 7. compute minimum next bid, 8. validate amount, 9. create
    bid, 10. update auction projection, 11. anti-sniping, 12. commit and
    publish events after commit.
    """
    assert_bidder_eligible(user)
    amount = parse_bid_amount(amount)
    idem_key = normalize_idempotency_key(idempotency_key)

    started = False
    extended = False
    previous_ends_at = None

    try:
        with transaction.atomic():
            try:
                auction = (
                    Auction.objects.select_for_update()
                    .select_related("vehicle")
                    .get(pk=auction_id)
                )
            except Auction.DoesNotExist:
                raise BidRejected("Auction not found.", code="AUCTION_NOT_FOUND", status_code=404)

            # Idempotency is checked before state/time rules so a network retry
            # still returns the original accepted bid even after the auction ends.
            if idem_key:
                existing = Bid.objects.filter(bidder=user, idempotency_key=idem_key).first()
                if existing is not None:
                    if existing.auction_id == auction.id and existing.amount == amount:
                        return BidOutcome(bid=existing, auction=auction, idempotent_replay=True)
                    raise BidRejected(
                        "This idempotency key was already used for a different bid.",
                        code="IDEMPOTENCY_CONFLICT",
                        status_code=409,
                    )

            now = timezone.now()

            if auction.status == Auction.Status.UPCOMING:
                started = start_auction_locked(auction, now)

            if auction.status == Auction.Status.DRAFT:
                raise BidRejected("This auction has not been published yet.", code="AUCTION_NOT_LIVE", status_code=409)
            if auction.status == Auction.Status.UPCOMING:
                raise BidRejected(
                    "Bidding has not opened yet for this auction.",
                    code="AUCTION_NOT_STARTED",
                    status_code=409,
                    details={"start_at": auction.start_at.isoformat()},
                )
            if auction.status == Auction.Status.CANCELLED:
                raise BidRejected("This auction was cancelled.", code="AUCTION_CANCELLED", status_code=409)
            if auction.status in (Auction.Status.COMPLETED, Auction.Status.UNSOLD):
                raise BidRejected(
                    "This auction has already ended.",
                    code="AUCTION_ENDED",
                    status_code=409,
                    details={"status": auction.status},
                )
            if now < auction.start_at:
                raise BidRejected("Bidding has not opened yet.", code="AUCTION_NOT_STARTED", status_code=409)
            if now >= auction.effective_end_at:
                raise BidRejected(
                    "This auction has reached its end time and is being finalized.",
                    code="AUCTION_ENDED",
                    status_code=409,
                )

            highest = (
                Bid.objects.filter(auction=auction, status=Bid.Status.ACCEPTED)
                .order_by("-amount", "-created_at")
                .first()
            )
            min_next = minimum_next_bid_for(auction, highest)
            if amount < min_next:
                raise BidRejected(
                    f"Your bid must be at least {auction.currency} {min_next:,.2f}.",
                    code="BID_TOO_LOW",
                    status_code=409,
                    details={
                        "minimum_next_bid": format(min_next, "f"),
                        "current_price": format(highest.amount if highest else auction.starting_price, "f"),
                        "currency": auction.currency,
                    },
                )

            previous_highest_bidder_id = highest.bidder_id if highest else None

            bid = Bid.objects.create(
                auction=auction,
                bidder=user,
                amount=amount,
                status=Bid.Status.ACCEPTED,
                idempotency_key=idem_key,
                request_metadata={"source": "api"},
            )

            # Keep the cached projection transactionally consistent with bids.
            auction.current_price = amount
            auction.current_highest_bid_id = bid.id
            auction.bids_count = Bid.objects.filter(auction=auction, status=Bid.Status.ACCEPTED).count()

            # Anti-sniping: extend when an accepted bid lands inside the final window.
            if (
                auction.anti_sniping_enabled
                and auction.can_extend
                and auction.extension_seconds > 0
                and now >= auction.effective_end_at - timedelta(seconds=auction.extension_seconds)
            ):
                previous_ends_at = auction.effective_end_at
                auction.effective_end_at = previous_ends_at + timedelta(seconds=auction.extension_seconds)
                auction.extension_count += 1
                extended = True
                log_action(
                    actor=user,
                    action="AUCTION_EXTENDED",
                    entity_type="Auction",
                    entity_id=auction.id,
                    reason="Anti-sniping extension",
                    before={"effective_end_at": previous_ends_at},
                    after={
                        "effective_end_at": auction.effective_end_at,
                        "extension_seconds": auction.extension_seconds,
                        "extension_count": auction.extension_count,
                    },
                )

            auction.save(
                update_fields=[
                    "current_price",
                    "current_highest_bid_id",
                    "bids_count",
                    "effective_end_at",
                    "extension_count",
                    "updated_at",
                ]
            )

            # Durable notifications inside the same transaction.
            if previous_highest_bidder_id and previous_highest_bidder_id != user.id:
                from django.contrib.auth import get_user_model

                previous_user = get_user_model().objects.filter(pk=previous_highest_bidder_id).first()
                if previous_user is not None:
                    create_notification(
                        user=previous_user,
                        type=Notification.Type.OUTBID,
                        title="You have been outbid",
                        message=(
                            f"A higher bid of {auction.currency} {amount:,.2f} was placed on {auction.title}. "
                            f"The next minimum bid is {auction.currency} {auction.minimum_next_bid:,.2f}."
                        ),
                        auction=auction,
                    )
            create_notification(
                user=user,
                type=Notification.Type.BID_ACCEPTED,
                title="Your bid was accepted",
                message=(
                    f"Your bid of {auction.currency} {amount:,.2f} is currently the highest on {auction.title}."
                ),
                auction=auction,
            )

            # Build all payloads before commit; publish only after commit.
            display_name = bidder_display_name(user.id)
            public_payload = events.bid_accepted_payload(auction, bid, display_name)
            extended_payload = (
                events.auction_extended_payload(auction, auction.extension_seconds, previous_ends_at)
                if extended
                else None
            )
            outbid_private = events.outbid_payload(auction) if previous_highest_bidder_id else None
            ends_at = auction.effective_end_at
            auction_id_value = auction.id

            def publish_after_commit():
                broadcast_auction(auction_id_value, public_payload)
                if extended_payload is not None:
                    broadcast_auction(auction_id_value, extended_payload)
                    from apps.auctions.services.lifecycle import _schedule_task

                    _schedule_task("apps.auctions.tasks.close_auction_task", auction_id_value, ends_at)
                if outbid_private is not None and previous_highest_bidder_id != user.id:
                    broadcast_user(previous_highest_bidder_id, outbid_private)

            transaction.on_commit(publish_after_commit)

            return BidOutcome(bid=bid, auction=auction, idempotent_replay=False, extended=extended, started=started)
    except IntegrityError as exc:
        # A concurrent uniqueness conflict (same idempotency key or same amount).
        logger.warning("Bid integrity conflict on auction %s: %s", auction_id, exc)
        if idem_key:
            existing = Bid.objects.filter(bidder=user, idempotency_key=idem_key).first()
            if existing is not None and existing.auction_id == UUID(str(auction_id)) and existing.amount == amount:
                auction = Auction.objects.get(pk=auction_id)
                return BidOutcome(bid=existing, auction=auction, idempotent_replay=True)
        raise BidRejected(
            "Another bid was accepted at the same moment. Please refresh and try again.",
            code="BID_CONFLICT",
            status_code=409,
        )
