from datetime import timedelta
from decimal import Decimal

import pytest
from django.core import mail
from django.core.cache import cache
from django.utils import timezone
from freezegun import freeze_time
from rest_framework.test import APIClient
from rest_framework.throttling import ScopedRateThrottle

from apps.audit.models import AuditLog
from apps.auctions.models import Auction, AuctionParticipant
from apps.bidding.models import Bid
from apps.notifications.models import Notification
from tests.conftest import client_for
from tests.helpers import make_auction, make_vehicle, place_bid_via_api

pytestmark = pytest.mark.django_db(transaction=True)


def test_first_bid_at_starting_price_is_accepted_and_projection_updated(bidder, bidder_client):
    auction = make_auction(status="LIVE", starting_price=Decimal("1000000"), minimum_increment=Decimal("50000"))
    r = place_bid_via_api(bidder_client, auction.id, "1000000.00", idempotency_key="bid-key-1")
    assert r.status_code == 201, r.data
    body = r.data
    assert body["bid"]["amount"] == "1000000.00"
    assert body["bid"]["status"] == "ACCEPTED"
    assert body["idempotent_replay"] is False
    assert body["auction"]["current_price"] == "1000000.00"
    assert body["auction"]["minimum_next_bid"] == "1050000.00"
    assert body["auction"]["status"] == "LIVE"

    auction.refresh_from_db()
    bid = Bid.objects.get(auction=auction)
    assert bid.amount == Decimal("1000000.00")
    assert bid.bidder_id == bidder.id
    assert auction.current_price == Decimal("1000000.00")
    assert auction.current_highest_bid_id == bid.id
    assert auction.bids_count == 1
    assert auction.minimum_next_bid == Decimal("1050000.00")
    assert "bidder" not in body["bid"]
    assert bidder.email not in str(body)


def test_minimum_increment_and_stale_bid_rules(bidder, bidder_client, bidder2, bidder2_client):
    auction = make_auction(status="LIVE", starting_price=Decimal("1000000"), minimum_increment=Decimal("50000"))

    r = place_bid_via_api(bidder_client, auction.id, "999999.99")
    assert r.status_code == 409
    assert r.data["code"] == "BID_TOO_LOW"
    assert r.data["errors"]["minimum_next_bid"] == "1000000.00"
    assert Bid.objects.count() == 0

    assert place_bid_via_api(bidder_client, auction.id, "1000000.00").status_code == 201

    # Exactly one increment is the new minimum
    r = place_bid_via_api(bidder2_client, auction.id, "1049999.99")
    assert r.status_code == 409
    assert r.data["code"] == "BID_TOO_LOW"
    assert r.data["errors"]["minimum_next_bid"] == "1050000.00"
    assert r.data["errors"]["current_price"] == "1000000.00"

    r = place_bid_via_api(bidder2_client, auction.id, "1050000.00")
    assert r.status_code == 201
    auction.refresh_from_db()
    assert auction.current_price == Decimal("1050000.00")
    assert auction.bids_count == 2
    assert auction.minimum_next_bid == Decimal("1100000.00")
    assert Bid.objects.filter(auction=auction).count() == 2

    # A lower stale bid from the original leader is rejected
    r = place_bid_via_api(bidder_client, auction.id, "1050000.00")
    assert r.status_code == 409
    r = place_bid_via_api(bidder_client, auction.id, "1075000.00")
    assert r.status_code == 409
    assert Bid.objects.filter(auction=auction).count() == 2


def test_bid_state_and_time_guards(bidder_client, bidder):
    draft = make_auction(status="DRAFT")
    r = place_bid_via_api(bidder_client, draft.id, "1000000.00")
    assert r.status_code == 409
    assert r.data["code"] == "AUCTION_NOT_LIVE"

    upcoming = make_auction(status="UPCOMING", start_delta=timedelta(hours=2), end_delta=timedelta(hours=4))
    r = place_bid_via_api(bidder_client, upcoming.id, "1000000.00")
    assert r.status_code == 409
    assert r.data["code"] == "AUCTION_NOT_STARTED"

    cancelled = make_auction(status="CANCELLED")
    r = place_bid_via_api(bidder_client, cancelled.id, "1000000.00")
    assert r.status_code == 409
    assert r.data["code"] == "AUCTION_CANCELLED"

    completed = make_auction(status="COMPLETED")
    r = place_bid_via_api(bidder_client, completed.id, "1000000.00")
    assert r.status_code == 409
    assert r.data["code"] == "AUCTION_ENDED"

    # LIVE status but the server time has passed the effective end time
    ended_by_time = make_auction(
        status="LIVE", start_delta=timedelta(hours=-2), end_delta=timedelta(seconds=-1)
    )
    r = place_bid_via_api(bidder_client, ended_by_time.id, "1000000.00")
    assert r.status_code == 409
    assert r.data["code"] == "AUCTION_ENDED"
    assert Bid.objects.count() == 0

    # Missing auction
    r = bidder_client.post(
        "/api/v1/auctions/00000000-0000-0000-0000-000000000000/bids/", {"amount": "1000000.00"}, format="json"
    )
    assert r.status_code == 404
    assert r.data["code"] == "AUCTION_NOT_FOUND"


def test_upcoming_auction_starts_lazily_on_due_bid(bidder_client, bidder):
    auction = make_auction(
        status="UPCOMING",
        start_delta=timedelta(seconds=-5),
        end_delta=timedelta(hours=1),
    )
    r = place_bid_via_api(bidder_client, auction.id, "1000000.00")
    assert r.status_code == 201, r.data
    assert r.data["started"] is True
    auction.refresh_from_db()
    assert auction.status == Auction.Status.LIVE
    assert AuditLog.objects.filter(action="AUCTION_STARTED", entity_id=str(auction.id)).exists()


def test_bid_eligibility_is_enforced_on_the_server(db, api, unverified_user, bidder):
    auction = make_auction(status="LIVE")

    # Anonymous
    r = place_bid_via_api(APIClient(), auction.id, "1000000.00")
    assert r.status_code == 401
    assert r.data["code"] == "AUTHENTICATION_REQUIRED"

    # Unverified
    r = place_bid_via_api(client_for(unverified_user), auction.id, "1000000.00")
    assert r.status_code == 403
    assert r.data["code"] == "EMAIL_NOT_VERIFIED"

    # Suspended: Django's auth backend invalidates the session for inactive users,
    # so the request is rejected as unauthenticated (401) before reaching the service.
    bidder.suspended_at = timezone.now()
    bidder.is_active = False
    bidder.save(update_fields=["suspended_at", "is_active"])
    r = place_bid_via_api(client_for(bidder), auction.id, "1000000.00")
    assert r.status_code in (401, 403)
    assert r.data["code"] in ("AUTHENTICATION_REQUIRED", "ACCOUNT_SUSPENDED")
    assert Bid.objects.count() == 0
    # Service-level eligibility also blocks a still-active session marked suspended.
    from apps.bidding.services.place_bid import place_bid
    from common.exceptions import BidRejected

    bidder.is_active = True
    bidder.suspended_at = timezone.now()
    bidder.save(update_fields=["is_active", "suspended_at"])
    with pytest.raises(BidRejected) as exc_info:
        place_bid(user=bidder, auction_id=auction.id, amount="1000000.00")
    assert exc_info.value.code == "ACCOUNT_SUSPENDED"
    assert exc_info.value.status_code == 403
    r = client_for(bidder).get("/api/v1/auth/me/")
    assert r.status_code == 403

    # Reactivated verified bidder can bid
    bidder.suspended_at = None
    bidder.is_active = True
    bidder.save(update_fields=["suspended_at", "is_active"])
    r = place_bid_via_api(client_for(bidder), auction.id, "1000000.00")
    assert r.status_code == 201


def test_idempotent_bid_requests_return_the_original_bid(bidder, bidder_client, bidder2_client):
    auction = make_auction(status="LIVE")
    first = place_bid_via_api(bidder_client, auction.id, "1000000.00", idempotency_key="retry-key-1")
    assert first.status_code == 201
    bid_id = first.data["bid"]["id"]

    replay = place_bid_via_api(bidder_client, auction.id, "1000000.00", idempotency_key="retry-key-1")
    assert replay.status_code == 200
    assert replay.data["idempotent_replay"] is True
    assert replay.data["bid"]["id"] == bid_id
    assert Bid.objects.filter(auction=auction).count() == 1

    # Same key with a different amount is a conflict
    conflict = place_bid_via_api(bidder_client, auction.id, "1000001.00", idempotency_key="retry-key-1")
    assert conflict.status_code == 409
    assert conflict.data["code"] == "IDEMPOTENCY_CONFLICT"

    # Same key used by a different user is independent
    other = place_bid_via_api(bidder2_client, auction.id, "1050000.00", idempotency_key="retry-key-1")
    assert other.status_code == 201

    # Header based idempotency key works too
    r = bidder_client.post(
        f"/api/v1/auctions/{auction.id}/bids/",
        {"amount": "1100000.00"},
        format="json",
        HTTP_IDEMPOTENCY_KEY="header-key-1",
    )
    assert r.status_code == 201
    r2 = bidder_client.post(
        f"/api/v1/auctions/{auction.id}/bids/",
        {"amount": "1100000.00"},
        format="json",
        HTTP_IDEMPOTENCY_KEY="header-key-1",
    )
    assert r2.status_code == 200
    assert r2.data["idempotent_replay"] is True
    assert Bid.objects.filter(auction=auction).count() == 3
    assert Bid.objects.get(idempotency_key="header-key-1").bidder_id == bidder.id


def test_amount_validation_uses_decimals(bidder_client):
    auction = make_auction(status="LIVE")
    for payload, expected in [
        ({"amount": "1000000.001"}, 400),
        ({"amount": "abc"}, 400),
        ({"amount": "-500"}, 400),
        ({"amount": "0"}, 400),
        ({"amount": None}, 400),
    ]:
        r = bidder_client.post(f"/api/v1/auctions/{auction.id}/bids/", payload, format="json")
        assert r.status_code == expected, (payload, r.data)
    assert Bid.objects.count() == 0

    # Decimal strings with 2 decimals are accepted exactly
    r = place_bid_via_api(bidder_client, auction.id, "1000000.50")
    assert r.status_code == 201
    assert r.data["bid"]["amount"] == "1000000.50"


def test_anti_sniping_extension_and_maximum_cap(bidder, bidder_client, bidder2, bidder2_client, bidder3):
    auction = make_auction(
        status="LIVE",
        start_delta=timedelta(hours=-1),
        end_delta=timedelta(seconds=20),
        extension_seconds=30,
        maximum_extensions=2,
        anti_sniping_enabled=True,
    )
    original_end = auction.effective_end_at
    t0 = original_end - timedelta(seconds=20)

    # Bid 1 at t0+1s: inside the final 30s window -> extends to t0+50s.
    with freeze_time(t0 + timedelta(seconds=1)):
        r = place_bid_via_api(bidder_client, auction.id, "1000000.00")
    assert r.status_code == 201
    assert r.data["extended"] is True
    auction.refresh_from_db()
    assert auction.effective_end_at == original_end + timedelta(seconds=30)
    assert auction.extension_count == 1
    assert r.data["auction"]["ends_at"] != original_end.isoformat().replace("+00:00", "Z")
    log = AuditLog.objects.filter(action="AUCTION_EXTENDED", entity_id=str(auction.id)).first()
    assert log is not None
    assert log.after_data["extension_count"] == 1

    # Bid 2 at t0+25s: inside the new final window (ends t0+50s) -> extends to t0+80s.
    with freeze_time(t0 + timedelta(seconds=25)):
        r = place_bid_via_api(bidder2_client, auction.id, "1050000.00")
    assert r.status_code == 201
    assert r.data["extended"] is True
    auction.refresh_from_db()
    assert auction.extension_count == 2
    assert auction.effective_end_at == original_end + timedelta(seconds=60)

    # Bid 3 at t0+55s: inside the final window but the cap of 2 extensions blocks it.
    with freeze_time(t0 + timedelta(seconds=55)):
        r = place_bid_via_api(client_for(bidder3), auction.id, "1100000.00")
    assert r.status_code == 201
    assert r.data["extended"] is False
    auction.refresh_from_db()
    assert auction.extension_count == 2
    assert auction.effective_end_at == original_end + timedelta(seconds=60)
    assert AuditLog.objects.filter(action="AUCTION_EXTENDED", entity_id=str(auction.id)).count() == 2


def test_anti_sniping_disabled_or_outside_window(bidder_client, bidder2_client):
    disabled = make_auction(
        status="LIVE", end_delta=timedelta(seconds=10), anti_sniping_enabled=False, extension_seconds=30
    )
    end = disabled.effective_end_at
    r = place_bid_via_api(bidder_client, disabled.id, "1000000.00")
    assert r.status_code == 201
    disabled.refresh_from_db()
    assert disabled.effective_end_at == end
    assert disabled.extension_count == 0

    early = make_auction(status="LIVE", end_delta=timedelta(hours=1), extension_seconds=30)
    end = early.effective_end_at
    r = place_bid_via_api(bidder_client, early.id, "1000000.00")
    assert r.status_code == 201
    assert r.data["extended"] is False
    early.refresh_from_db()
    assert early.effective_end_at == end
    assert early.extension_count == 0


def test_outbid_and_accepted_notifications_are_created(bidder, bidder_client, bidder2, bidder2_client):
    auction = make_auction(status="LIVE")
    place_bid_via_api(bidder_client, auction.id, "1000000.00")
    assert Notification.objects.filter(user=bidder, type="BID_ACCEPTED", auction=auction).count() == 1
    assert Notification.objects.filter(user=bidder, type="OUTBID").count() == 0

    r = place_bid_via_api(bidder2_client, auction.id, "1050000.00")
    assert r.status_code == 201
    assert Notification.objects.filter(user=bidder, type="OUTBID", auction=auction).count() == 1
    outbid = Notification.objects.get(user=bidder, type="OUTBID", auction=auction)
    assert "1,050,000.00" in outbid.message
    assert Notification.objects.filter(user=bidder2, type="BID_ACCEPTED", auction=auction).count() == 1

    # Outbid preference disabled means no in-app notification row
    bidder.notify_outbid = False
    bidder.save(update_fields=["notify_outbid"])
    r = place_bid_via_api(bidder_client, auction.id, "1100000.00")
    assert r.status_code == 201
    assert Notification.objects.filter(user=bidder, type="OUTBID", auction=auction).count() == 1

    # Emails are queued for notifications
    assert len(mail.outbox) >= 2


def test_accepted_bids_are_immutable(bidder, bidder_client):
    auction = make_auction(status="LIVE")
    place_bid_via_api(bidder_client, auction.id, "1000000.00")
    bid = Bid.objects.get(auction=auction)
    bid.amount = Decimal("1.00")
    with pytest.raises(ValueError):
        bid.save()
    with pytest.raises(ValueError):
        bid.delete()
    bid.refresh_from_db()
    assert bid.amount == Decimal("1000000.00")


def test_bid_endpoint_is_rate_limited(bidder_client, monkeypatch):
    monkeypatch.setattr(ScopedRateThrottle, "THROTTLE_RATES", {"bid_create": "2/min"})
    cache.clear()
    auction = make_auction(status="LIVE")
    r1 = place_bid_via_api(bidder_client, auction.id, "1000000.00")
    r2 = place_bid_via_api(bidder_client, auction.id, "1050000.00")
    r3 = place_bid_via_api(bidder_client, auction.id, "1100000.00")
    assert (r1.status_code, r2.status_code, r3.status_code) == (201, 201, 429)
    assert r3.data["code"] == "THROTTLED"


def test_bid_succeeds_even_when_notification_email_delivery_fails(bidder_client, monkeypatch):
    from apps.notifications.tasks import send_notification_email_task

    def failing_delay(*args, **kwargs):
        raise RuntimeError("SMTP server unavailable")

    monkeypatch.setattr(send_notification_email_task, "delay", failing_delay)
    auction = make_auction(status="LIVE")
    r = place_bid_via_api(bidder_client, auction.id, "1000000.00", idempotency_key="smtp-down-bid")
    assert r.status_code == 201, r.data
    assert Bid.objects.filter(auction=auction).count() == 1
    assert Notification.objects.filter(auction=auction, type="BID_ACCEPTED").count() == 1


def test_join_auction_is_idempotent_and_requires_authentication(api, bidder, bidder_client, bidder2_client):
    live = make_auction(status="LIVE")
    r = api.post(f"/api/v1/auctions/{live.id}/join/")
    assert r.status_code in (401, 403)
    r = bidder_client.post(f"/api/v1/auctions/{live.id}/join/")
    assert r.status_code == 200
    assert r.data["joined"] is True and r.data["created"] is True
    r = bidder_client.post(f"/api/v1/auctions/{live.id}/join/")
    assert r.status_code == 200
    assert r.data["created"] is False
    assert AuctionParticipant.objects.filter(auction=live, user=bidder).count() == 1

    ended = make_auction(status="COMPLETED")
    r = bidder2_client.post(f"/api/v1/auctions/{ended.id}/join/")
    assert r.status_code == 409
    assert r.data["code"] == "AUCTION_ENDED"

    draft = make_auction(status="DRAFT")
    r = bidder2_client.post(f"/api/v1/auctions/{draft.id}/join/")
    assert r.status_code == 404
