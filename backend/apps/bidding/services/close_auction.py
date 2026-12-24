"""Idempotent auction finalization: reserve rules, winner determination, notifications."""
import logging

from django.db import transaction
from django.utils import timezone

from apps.audit.services.logging import log_action
from apps.auctions.models import Auction, AuctionResult
from apps.auctions.services import events
from apps.bidding.models import Bid
from common.exceptions import InvalidTransition
from common.realtime import broadcast_auction

logger = logging.getLogger(__name__)


def finalize_auction_locked(auction, *, actor=None, reason="SCHEDULED", force=False):
    """Finalize an auction whose row is already locked by the caller.

    Returns (auction, created). Repeated calls are idempotent and never create
    a second result.
    """
    if auction.status in Auction.ENDED_STATUSES:
        return auction, False
    if auction.status == Auction.Status.DRAFT:
        raise InvalidTransition(
            "Draft auctions cannot be closed. Publish or cancel them instead.",
            code="INVALID_TRANSITION",
            status_code=409,
        )

    now = timezone.now()
    if not force and now < auction.effective_end_at:
        return auction, False
    if not force and auction.status == Auction.Status.UPCOMING:
        # Never started and now past its end time.
        pass

    existing = AuctionResult.objects.filter(auction=auction).first()
    if existing is not None and auction.status in Auction.ENDED_STATUSES:
        return auction, False

    highest = (
        Bid.objects.filter(auction=auction, status=Bid.Status.ACCEPTED)
        .select_related("bidder")
        .order_by("-amount", "-created_at")
        .first()
    )
    before = {"status": auction.status}
    status_before_finalize = auction.status

    winner = None
    winning_bid = None
    final_amount = None
    if highest is None:
        new_status = Auction.Status.UNSOLD
        result_status = AuctionResult.ResultStatus.UNSOLD_NO_BIDS
        finalization_reason = "Auction ended without any qualifying bids."
    elif auction.reserve_price is not None and highest.amount < auction.reserve_price:
        new_status = Auction.Status.UNSOLD
        result_status = AuctionResult.ResultStatus.UNSOLD_RESERVE_NOT_MET
        finalization_reason = "Reserve price was not met."
    else:
        new_status = Auction.Status.COMPLETED
        result_status = AuctionResult.ResultStatus.SOLD
        winner = highest.bidder
        winning_bid = highest
        final_amount = highest.amount
        finalization_reason = reason if reason else "Auction completed."

    if not highest and auction.status == Auction.Status.UPCOMING:
        finalization_reason = "Auction ended before bidding opened."

    auction.status = new_status
    auction.closed_at = now
    update_fields = ["status", "closed_at", "updated_at"]
    if highest is not None:
        auction.current_price = highest.amount
        auction.current_highest_bid_id = highest.id
        auction.bids_count = Bid.objects.filter(auction=auction, status=Bid.Status.ACCEPTED).count()
        update_fields += ["current_price", "current_highest_bid_id", "bids_count"]
    auction.save(update_fields=update_fields)

    result, created = AuctionResult.objects.get_or_create(
        auction=auction,
        defaults={
            "winner": winner,
            "winning_bid": winning_bid,
            "final_amount": final_amount,
            "result_status": result_status,
            "finalized_at": now,
            "finalization_reason": finalization_reason[:255],
        },
    )
    if not created:
        # Result already existed (should be unreachable because terminal states return early).
        return auction, False

    log_action(
        actor=actor,
        action="AUCTION_CLOSED",
        entity_type="Auction",
        entity_id=auction.id,
        reason=finalization_reason,
        before=before,
        after={
            "status": new_status,
            "status_before": status_before_finalize,
            "result_status": result_status,
            "final_amount": final_amount,
            "winner_id": winner.id if winner else None,
            "winning_bid_id": winning_bid.id if winning_bid else None,
        },
    )

    _create_result_notifications(auction, result, highest)

    payload = events.auction_ended_payload(auction, result)
    auction_id = auction.id
    transaction.on_commit(lambda: broadcast_auction(auction_id, payload))
    return auction, True


@transaction.atomic
def close_auction(auction_id, *, actor=None, reason="SCHEDULED", force=False):
    """Lock the auction row and finalize it. Returns (auction, created)."""
    auction = Auction.objects.select_for_update().select_related("vehicle").get(pk=auction_id)
    return finalize_auction_locked(auction, actor=actor, reason=reason, force=force)


def _create_result_notifications(auction, result, highest):
    from django.contrib.auth import get_user_model

    from apps.notifications.models import Notification
    from apps.notifications.services.dispatch import create_notification

    User = get_user_model()
    bidder_ids = list(
        Bid.objects.filter(auction=auction, status=Bid.Status.ACCEPTED)
        .values_list("bidder_id", flat=True)
        .distinct()
    )
    users = {u.id: u for u in User.objects.filter(id__in=bidder_ids, is_active=True)}

    if result.result_status == AuctionResult.ResultStatus.SOLD:
        winner = users.get(result.winner_id)
        if winner is not None:
            create_notification(
                user=winner,
                type=Notification.Type.AUCTION_WON,
                title="You won the auction",
                message=(
                    f"Congratulations! Your winning bid of {auction.currency} {result.final_amount:,.2f} "
                    f"won {auction.title}. Our team will contact you about the next steps."
                ),
                auction=auction,
            )
        for user in users.values():
            if user.id == result.winner_id:
                continue
            create_notification(
                user=user,
                type=Notification.Type.AUCTION_LOST,
                title="Auction ended",
                message=f"The auction for {auction.title} has ended. You did not win this auction.",
                auction=auction,
            )
    else:
        for user in users.values():
            create_notification(
                user=user,
                type=Notification.Type.AUCTION_UNSOLD,
                title="Auction ended without a sale",
                message=(
                    f"The auction for {auction.title} ended without a qualifying sale "
                    f"({result.get_result_status_display()})."
                ),
                auction=auction,
            )
