from datetime import timedelta
from decimal import Decimal

import pytest
from django.utils import timezone

from apps.audit.models import AuditLog
from apps.auctions.models import Auction, AuctionParticipant, AuctionResult
from apps.auctions.services.lifecycle import (
    cancel_auction,
    process_due_auctions,
    publish_auction,
    send_start_reminders,
    start_auction,
)
from apps.bidding.models import Bid
from apps.bidding.services.close_auction import close_auction
from apps.notifications.models import Notification
from apps.watchlist.models import WatchlistItem
from common.exceptions import DomainError, InvalidTransition
from tests.conftest import client_for
from tests.helpers import make_auction, make_vehicle, place_bid_via_api

pytestmark = pytest.mark.django_db(transaction=True)


def test_publish_validation_requires_future_end_and_unarchived_vehicle(db, admin_user):
    vehicle = make_vehicle()
    now = timezone.now()
    auction = make_auction(vehicle=vehicle, status="DRAFT", start_delta=timedelta(hours=-3), end_delta=timedelta(hours=-1))
    with pytest.raises(DomainError) as exc:
        publish_auction(auction.id, actor=admin_user)
    assert exc.value.code == "AUCTION_NOT_PUBLISHABLE"
    assert "end_at" in exc.value.details

    archived = make_vehicle(is_archived=True)
    draft2 = make_auction(vehicle=archived, status="DRAFT", start_delta=timedelta(hours=1), end_delta=timedelta(hours=2))
    with pytest.raises(DomainError) as exc:
        publish_auction(draft2.id, actor=admin_user)
    assert "vehicle" in exc.value.details

    draft3 = make_auction(status="DRAFT", start_delta=timedelta(hours=1), end_delta=timedelta(hours=2))
    published = publish_auction(draft3.id, actor=admin_user)
    assert published.status == "UPCOMING"
    assert published.published_at is not None
    assert AuditLog.objects.filter(action="AUCTION_PUBLISHED", entity_id=str(draft3.id)).exists()
    with pytest.raises(InvalidTransition):
        publish_auction(draft3.id, actor=admin_user)


def test_process_due_auctions_starts_and_closes_and_is_idempotent(db):
    due_upcoming = make_auction(status="UPCOMING", start_delta=timedelta(seconds=-10), end_delta=timedelta(hours=1))
    future_upcoming = make_auction(status="UPCOMING", start_delta=timedelta(hours=2), end_delta=timedelta(hours=4))
    overdue_live = make_auction(status="LIVE", start_delta=timedelta(hours=-2), end_delta=timedelta(seconds=-5))
    overdue_upcoming = make_auction(status="UPCOMING", start_delta=timedelta(hours=-2), end_delta=timedelta(seconds=-5))
    draft = make_auction(status="DRAFT", start_delta=timedelta(hours=-2), end_delta=timedelta(seconds=-5))
    published_recent = make_auction(status="LIVE", start_delta=timedelta(minutes=-5), end_delta=timedelta(hours=2))

    result = process_due_auctions()
    assert result == {"started": 1, "closed": 2}
    for model, expected in [
        (due_upcoming, "LIVE"),
        (future_upcoming, "UPCOMING"),
        (overdue_live, "UNSOLD"),
        (overdue_upcoming, "UNSOLD"),
        (draft, "DRAFT"),
        (published_recent, "LIVE"),
    ]:
        model.refresh_from_db()
        assert model.status == expected

    assert AuctionResult.objects.get(auction=overdue_live).result_status == "UNSOLD_NO_BIDS"
    assert AuctionResult.objects.get(auction=overdue_upcoming).result_status == "UNSOLD_NO_BIDS"
    assert AuditLog.objects.filter(action="AUCTION_STARTED", entity_id=str(due_upcoming.id)).count() == 1
    assert AuditLog.objects.filter(action="AUCTION_CLOSED", entity_id=str(overdue_live.id)).count() == 1

    # Recovery scan is idempotent
    second = process_due_auctions()
    assert second == {"started": 0, "closed": 0}
    assert AuctionResult.objects.filter(auction=overdue_live).count() == 1


def test_start_auction_respects_schedule(db):
    early = make_auction(status="UPCOMING", start_delta=timedelta(minutes=5), end_delta=timedelta(hours=1))
    assert start_auction(early.id) is False
    early.refresh_from_db()
    assert early.status == "UPCOMING"
    due = make_auction(status="UPCOMING", start_delta=timedelta(seconds=-1), end_delta=timedelta(hours=1))
    assert start_auction(due.id) is True
    due.refresh_from_db()
    assert due.status == "LIVE"
    assert start_auction(due.id) is False


def test_close_auction_reserve_not_met_is_unsold_without_winner(bidder, bidder2):
    auction = make_auction(
        status="LIVE",
        starting_price=Decimal("1000000"),
        minimum_increment=Decimal("50000"),
        reserve_price=Decimal("1200000"),
    )
    assert place_bid_via_api(client_for(bidder), auction.id, "1000000.00", "reserve-1").status_code == 201
    assert place_bid_via_api(client_for(bidder2), auction.id, "1050000.00", "reserve-2").status_code == 201
    auction_obj, created = close_auction(auction.id, reason="SCHEDULED", force=True)
    assert created is True
    assert auction_obj.status == "UNSOLD"
    result = AuctionResult.objects.get(auction=auction)
    assert result.result_status == "UNSOLD_RESERVE_NOT_MET"
    assert result.winner is None
    assert result.winning_bid is None
    assert result.final_amount is None
    assert "reserve" in result.finalization_reason.lower()
    assert Bid.objects.filter(auction=auction).count() == 2
    assert Notification.objects.filter(type="AUCTION_UNSOLD", auction=auction).count() == 2
    assert Notification.objects.filter(type="AUCTION_WON", auction=auction).count() == 0


def test_close_auction_sold_determines_winner_and_notifies_once(bidder, bidder2, bidder3):
    auction = make_auction(
        status="LIVE",
        starting_price=Decimal("1000000"),
        minimum_increment=Decimal("50000"),
        reserve_price=Decimal("1050000"),
    )
    place_bid_via_api(client_for(bidder), auction.id, "1000000.00", "sold-1")
    place_bid_via_api(client_for(bidder2), auction.id, "1050000.00", "sold-2")
    highest = place_bid_via_api(client_for(bidder3), auction.id, "1100000.00", "sold-3")
    winning_bid_id = highest.data["bid"]["id"]

    # Not due yet: no finalization without force
    auction_obj, created = close_auction(auction.id, reason="SCHEDULED", force=False)
    assert created is False
    assert auction_obj.status == "LIVE"

    auction_obj, created = close_auction(auction.id, reason="SCHEDULED", force=True)
    assert created is True
    assert auction_obj.status == "COMPLETED"
    assert auction_obj.closed_at is not None
    result = AuctionResult.objects.get(auction=auction)
    assert result.result_status == "SOLD"
    assert result.winner_id == bidder3.id
    assert str(result.winning_bid_id) == winning_bid_id
    assert result.final_amount == Decimal("1100000.00")

    # Idempotent repeat
    auction_obj2, created2 = close_auction(auction.id, reason="SCHEDULED", force=True)
    assert created2 is False
    assert auction_obj2.status == "COMPLETED"
    assert AuctionResult.objects.filter(auction=auction).count() == 1
    assert AuditLog.objects.filter(action="AUCTION_CLOSED", entity_id=str(auction.id)).count() == 1

    assert Notification.objects.filter(user=bidder3, type="AUCTION_WON", auction=auction).count() == 1
    assert Notification.objects.filter(user=bidder, type="AUCTION_LOST", auction=auction).count() == 1
    assert Notification.objects.filter(user=bidder2, type="AUCTION_LOST", auction=auction).count() == 1
    won = Notification.objects.get(user=bidder3, type="AUCTION_WON", auction=auction)
    assert "1,100,000.00" in won.message


def test_close_auction_without_bids_is_unsold(db):
    auction = make_auction(status="LIVE")
    auction_obj, created = close_auction(auction.id, force=True)
    assert created is True
    assert auction_obj.status == "UNSOLD"
    result = AuctionResult.objects.get(auction=auction)
    assert result.result_status == "UNSOLD_NO_BIDS"
    assert result.winner is None


def test_no_bid_is_accepted_after_effective_end(db, bidder):
    auction = make_auction(status="LIVE", start_delta=timedelta(hours=-2), end_delta=timedelta(seconds=-1))
    r = place_bid_via_api(client_for(bidder), auction.id, "1000000.00")
    assert r.status_code == 409
    assert r.data["code"] == "AUCTION_ENDED"


def test_cancel_auction_preserves_bids_and_notifies_participants(admin_user, bidder, bidder2):
    auction = make_auction(status="LIVE")
    place_bid_via_api(client_for(bidder), auction.id, "1000000.00", "cancel-1")
    AuctionParticipant.objects.create(auction=auction, user=bidder2)

    with pytest.raises(DomainError) as exc:
        cancel_auction(auction.id, actor=admin_user, reason="  ")
    assert exc.value.code == "REASON_REQUIRED"

    cancelled = cancel_auction(auction.id, actor=admin_user, reason="Seller withdrew the vehicle")
    assert cancelled.status == "CANCELLED"
    assert cancelled.closed_at is not None
    assert Bid.objects.filter(auction=auction).count() == 1
    result = AuctionResult.objects.get(auction=auction)
    assert result.result_status == "CANCELLED"
    assert result.winner is None
    assert "withdrew" in result.finalization_reason
    assert Notification.objects.filter(type="AUCTION_CANCELLED", auction=auction, user=bidder).count() == 1
    assert Notification.objects.filter(type="AUCTION_CANCELLED", auction=auction, user=bidder2).count() == 1
    log = AuditLog.objects.get(action="AUCTION_CANCELLED", entity_id=str(auction.id))
    assert log.reason == "Seller withdrew the vehicle"
    assert log.actor_id == admin_user.id
    with pytest.raises(InvalidTransition):
        cancel_auction(auction.id, actor=admin_user, reason="second try")


def test_start_reminders_are_sent_once_to_watchers_and_participants(bidder, bidder2):
    auction = make_auction(status="UPCOMING", start_delta=timedelta(minutes=10), end_delta=timedelta(hours=2))
    WatchlistItem.objects.create(user=bidder, auction=auction)
    AuctionParticipant.objects.create(user=bidder2, auction=auction)
    far_auction = make_auction(status="UPCOMING", start_delta=timedelta(hours=5), end_delta=timedelta(hours=8))
    WatchlistItem.objects.create(user=bidder, auction=far_auction)

    assert send_start_reminders() == 1
    assert Notification.objects.filter(type="AUCTION_STARTING_SOON", auction=auction, user=bidder).count() == 1
    assert Notification.objects.filter(type="AUCTION_STARTING_SOON", auction=auction, user=bidder2).count() == 1
    assert Notification.objects.filter(auction=far_auction, type="AUCTION_STARTING_SOON").count() == 0
    assert send_start_reminders() == 0
    assert Notification.objects.filter(type="AUCTION_STARTING_SOON", auction=auction).count() == 2
    auction.refresh_from_db()
    assert auction.start_reminder_sent_at is not None


def test_draft_auction_cannot_be_closed(admin_user):
    auction = make_auction(status="DRAFT")
    with pytest.raises(InvalidTransition):
        close_auction(auction.id, actor=admin_user, reason="manual", force=True)
    auction.refresh_from_db()
    assert auction.status == "DRAFT"


def test_internal_tick_endpoint_requires_token_and_runs_lifecycle(api, settings):
    due_upcoming = make_auction(status="UPCOMING", start_delta=timedelta(seconds=-10), end_delta=timedelta(hours=1))
    overdue_live = make_auction(status="LIVE", start_delta=timedelta(hours=-2), end_delta=timedelta(seconds=-5))

    # Disabled by default: token not configured -> indistinguishable from a missing route
    settings.TICK_TOKEN = ""
    assert api.post("/api/v1/internal/tick/").status_code == 404
    assert api.post("/api/v1/internal/tick/", HTTP_X_TICK_TOKEN="anything").status_code == 404

    settings.TICK_TOKEN = "tick-secret-token"
    # Missing or wrong token is rejected
    assert api.post("/api/v1/internal/tick/").status_code == 404
    assert api.post("/api/v1/internal/tick/", HTTP_X_TICK_TOKEN="wrong").status_code == 404

    # Valid token runs the same idempotent scan as Celery Beat
    response = api.post("/api/v1/internal/tick/", HTTP_X_TICK_TOKEN="tick-secret-token")
    assert response.status_code == 200, response.data
    assert response.data["ok"] is True
    assert response.data["started"] == 1
    assert response.data["closed"] == 1
    due_upcoming.refresh_from_db()
    overdue_live.refresh_from_db()
    assert due_upcoming.status == "LIVE"
    assert overdue_live.status == "UNSOLD"

    # GET works too (for simple external cron services)
    second = api.get("/api/v1/internal/tick/", HTTP_X_TICK_TOKEN="tick-secret-token")
    assert second.status_code == 200
    assert second.data["started"] == 0
    assert second.data["closed"] == 0
