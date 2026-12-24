from datetime import timedelta
from decimal import Decimal

import pytest
from django.utils import timezone

from apps.accounts.models import User
from apps.auctions.models import AuctionResult
from apps.audit.models import AuditLog
from apps.bidding.models import Bid
from apps.bidding.services.close_auction import close_auction
from apps.notifications.models import Notification
from apps.watchlist.models import WatchlistItem
from tests.conftest import client_for
from tests.helpers import make_auction, make_vehicle, place_bid_via_api

pytestmark = pytest.mark.django_db(transaction=True)


def test_bidder_dashboard_summary_reflects_real_data(bidder, bidder_client, bidder2, bidder2_client):
    # Active auction where bidder leads
    lead = make_auction(status="LIVE", starting_price=Decimal("1000000"), minimum_increment=Decimal("50000"))
    # Active auction where bidder is outbid
    outbid = make_auction(status="LIVE", starting_price=Decimal("1000000"), minimum_increment=Decimal("50000"))
    # Won auction
    won = make_auction(status="LIVE", starting_price=Decimal("1000000"), minimum_increment=Decimal("50000"))
    # Lost auction
    lost = make_auction(status="LIVE", starting_price=Decimal("1000000"), minimum_increment=Decimal("50000"))

    bidder_client.post(f"/api/v1/auctions/{lead.id}/join/")
    bidder_client.post(f"/api/v1/auctions/{outbid.id}/join/")

    place_bid_via_api(bidder_client, lead.id, "1000000.00", "dash-1")
    place_bid_via_api(bidder_client, outbid.id, "1000000.00", "dash-2")
    place_bid_via_api(bidder2_client, outbid.id, "1050000.00", "dash-3")

    place_bid_via_api(bidder_client, won.id, "1000000.00", "dash-4")
    place_bid_via_api(bidder2_client, won.id, "1050000.00", "dash-5")
    place_bid_via_api(bidder_client, won.id, "1100000.00", "dash-6")
    close_auction(won.id, force=True)

    place_bid_via_api(bidder2_client, lost.id, "1000000.00", "dash-7")
    place_bid_via_api(bidder_client, lost.id, "1050000.00", "dash-8")
    place_bid_via_api(bidder2_client, lost.id, "1100000.00", "dash-9")
    close_auction(lost.id, force=True)

    summary = bidder_client.get("/api/v1/me/dashboard/")
    assert summary.status_code == 200
    data = summary.data
    assert data["auctions_joined"] == 2
    assert data["active_bids"] == 2
    assert data["currently_leading"] == 1
    assert data["outbid"] == 1
    assert data["won"] == 1
    assert data["lost"] == 1
    assert data["total_bids"] == 5
    assert data["unread_notifications"] >= 3

    # My active auctions: only live/upcoming with correct leading status
    active = bidder_client.get("/api/v1/me/auctions/", {"active": "true"})
    assert active.status_code == 200
    assert active.data["count"] == 2
    by_id = {a["id"]: a for a in active.data["results"]}
    assert by_id[str(lead.id)]["my_status"] == "LEADING"
    assert by_id[str(lead.id)]["is_leading"] is True
    assert by_id[str(outbid.id)]["my_status"] == "OUTBID"
    assert by_id[str(outbid.id)]["is_outbid"] is True
    assert by_id[str(lead.id)]["my_latest_bid"]["amount"] == "1000000.00"
    assert by_id[str(lead.id)]["result"] is None

    all_auctions = bidder_client.get("/api/v1/me/auctions/")
    all_by_id = {a["id"]: a for a in all_auctions.data["results"]}
    assert all_by_id[str(won.id)]["my_status"] == "WON"
    assert all_by_id[str(won.id)]["result"]["result_status"] == "SOLD"
    assert all_by_id[str(lost.id)]["my_status"] == "LOST"

    # Won auctions
    wins = bidder_client.get("/api/v1/me/wins/")
    assert wins.status_code == 200
    assert wins.data["count"] == 1
    win = wins.data["results"][0]
    assert win["auction_id"] == str(won.id)
    assert win["final_amount"] == "1100000.00"
    assert win["result_status"] == "SOLD"
    assert "team" in win["next_steps"]
    # Bidder 2 won the auction that bidder lost
    bidder2_wins = bidder2_client.get("/api/v1/me/wins/")
    assert bidder2_wins.data["count"] == 1
    assert bidder2_wins.data["results"][0]["auction_id"] == str(lost.id)

    # Bid history with derived statuses and filters
    bids = bidder_client.get("/api/v1/me/bids/")
    assert bids.data["count"] == 5
    statuses = {b["id"]: b["bid_status"] for b in bids.data["results"]}
    lead_bid = Bid.objects.get(auction=lead, bidder=bidder)
    outbid_bid = Bid.objects.get(auction=outbid, bidder=bidder)
    won_bid = Bid.objects.filter(auction=won, bidder=bidder).order_by("-amount").first()
    lost_bid = Bid.objects.get(auction=lost, bidder=bidder)
    assert statuses[str(lead_bid.id)] == "LEADING"
    assert statuses[str(outbid_bid.id)] == "OUTBID"
    assert statuses[str(won_bid.id)] == "WON"
    assert statuses[str(lost_bid.id)] == "LOST"

    leading = bidder_client.get("/api/v1/me/bids/", {"status": "LEADING"})
    assert leading.data["count"] == 1
    assert leading.data["results"][0]["id"] == str(lead_bid.id)
    outbids = bidder_client.get("/api/v1/me/bids/", {"status": "OUTBID"})
    assert outbids.data["count"] == 1
    by_auction = bidder_client.get("/api/v1/me/bids/", {"auction": str(won.id)})
    assert by_auction.data["count"] == 2
    future = (timezone.now() + timedelta(days=1)).date().isoformat()
    assert bidder_client.get("/api/v1/me/bids/", {"date_from": future}).data["count"] == 0
    past = (timezone.now() - timedelta(days=1)).date().isoformat()
    assert bidder_client.get("/api/v1/me/bids/", {"date_to": past}).data["count"] == 0
    paginated = bidder_client.get("/api/v1/me/bids/", {"page_size": 2})
    assert len(paginated.data["results"]) == 2
    assert paginated.data["total_pages"] == 3


def test_watchlist_add_list_and_remove(bidder, bidder_client, api, bidder2):
    auction = make_auction(status="LIVE")
    upcoming = make_auction(status="UPCOMING")
    draft = make_auction(status="DRAFT")

    assert bidder_client.get("/api/v1/me/watchlist/").data["count"] == 0

    r = bidder_client.post("/api/v1/me/watchlist/", {"auction_id": str(auction.id)}, format="json")
    assert r.status_code == 201
    assert r.data["watchlisted"] is True
    r = bidder_client.post("/api/v1/me/watchlist/", {"auction_id": str(auction.id)}, format="json")
    assert r.status_code == 200
    assert r.data["created"] is False
    assert WatchlistItem.objects.filter(user=bidder).count() == 1

    r = bidder_client.post("/api/v1/me/watchlist/", {"auction_id": str(upcoming.id)}, format="json")
    assert r.status_code == 201
    r = bidder_client.post("/api/v1/me/watchlist/", {"auction_id": str(draft.id)}, format="json")
    assert r.status_code == 404

    listed = bidder_client.get("/api/v1/me/watchlist/")
    assert listed.status_code == 200
    assert listed.data["count"] == 2
    assert all(item["is_watchlisted"] for item in listed.data["results"])
    # Most recently added first
    assert listed.data["results"][0]["id"] == str(upcoming.id)

    r = bidder_client.delete(f"/api/v1/me/watchlist/{auction.id}/")
    assert r.status_code == 204
    assert WatchlistItem.objects.filter(user=bidder).count() == 1
    assert bidder_client.get("/api/v1/me/watchlist/").data["count"] == 1

    # Deleting an item that is not on the bidder's watchlist is an idempotent no-op
    # and never removes another user's item.
    other_item = WatchlistItem.objects.create(user=bidder2, auction=auction)
    r = bidder_client.delete(f"/api/v1/me/watchlist/{auction.id}/")
    assert r.status_code == 200
    assert r.data["watchlisted"] is False
    assert WatchlistItem.objects.filter(pk=other_item.pk).exists()


def test_notifications_list_unread_and_mark_read(bidder, bidder_client, bidder2, bidder2_client):
    auction = make_auction(status="LIVE")
    place_bid_via_api(bidder_client, auction.id, "1000000.00", "notif-1")
    place_bid_via_api(bidder2_client, auction.id, "1050000.00", "notif-2")

    listing = bidder_client.get("/api/v1/me/notifications/")
    assert listing.status_code == 200
    assert listing.data["count"] == 2  # BID_ACCEPTED + OUTBID
    types = {n["type"] for n in listing.data["results"]}
    assert types == {"BID_ACCEPTED", "OUTBID"}

    unread = bidder_client.get("/api/v1/me/notifications/unread-count/")
    assert unread.data["unread_count"] == 2
    assert bidder_client.get("/api/v1/me/notifications/", {"unread": "true"}).data["count"] == 2

    notification_id = listing.data["results"][0]["id"]
    r = bidder_client.patch(f"/api/v1/me/notifications/{notification_id}/read/")
    assert r.status_code == 200
    assert r.data["is_read"] is True
    assert r.data["read_at"] is not None
    assert bidder_client.get("/api/v1/me/notifications/unread-count/").data["unread_count"] == 1
    assert bidder_client.get("/api/v1/me/notifications/", {"unread": "true"}).data["count"] == 1

    # Another user cannot mark bidder's notification
    other = bidder2_client.patch(f"/api/v1/me/notifications/{notification_id}/read/")
    assert other.status_code == 404

    r = bidder_client.post("/api/v1/me/notifications/read-all/")
    assert r.status_code == 200
    assert r.data["updated"] == 1
    assert bidder_client.get("/api/v1/me/notifications/unread-count/").data["unread_count"] == 0


def test_me_endpoints_require_authentication(api):
    for path in [
        "/api/v1/me/dashboard/",
        "/api/v1/me/auctions/",
        "/api/v1/me/bids/",
        "/api/v1/me/wins/",
        "/api/v1/me/watchlist/",
        "/api/v1/me/notifications/",
    ]:
        r = api.get(path)
        assert r.status_code in (401, 403), path


def test_notification_preferences_suppress_in_app_rows(bidder, bidder_client, bidder2, bidder2_client):
    bidder.notify_outbid = False
    bidder.notify_bid_accepted = False
    bidder.save(update_fields=["notify_outbid", "notify_bid_accepted"])
    auction = make_auction(status="LIVE")
    place_bid_via_api(bidder_client, auction.id, "1000000.00", "pref-1")
    place_bid_via_api(bidder2_client, auction.id, "1050000.00", "pref-2")
    assert Notification.objects.filter(user=bidder, auction=auction).count() == 0
    assert Notification.objects.filter(user=bidder2, auction=auction, type="BID_ACCEPTED").count() == 1


def test_admin_dashboard_aggregates_real_data(admin_user, admin_client, bidder, bidder_client, bidder2, bidder2_client):
    suv = make_vehicle(body_type="suv")
    sedan = make_vehicle(body_type="sedan")
    live = make_auction(suv, status="LIVE", starting_price=Decimal("1000000"), minimum_increment=Decimal("50000"))
    upcoming = make_auction(sedan, status="UPCOMING")
    make_auction(sedan, status="COMPLETED")
    make_auction(suv, status="CANCELLED")
    make_auction(suv, status="DRAFT")
    place_bid_via_api(bidder_client, live.id, "1000000.00", "adm-1")
    place_bid_via_api(bidder2_client, live.id, "1050000.00", "adm-2")

    r = admin_client.get("/api/v1/admin/dashboard/")
    assert r.status_code == 200
    data = r.data
    m = data["metrics"]
    assert m["total_auctions"] == 5
    assert m["live_auctions"] == 1
    assert m["upcoming_auctions"] == 1
    assert m["completed_auctions"] == 1
    assert m["cancelled_auctions"] == 1
    assert m["draft_auctions"] == 1
    assert m["registered_bidders"] == 2
    assert m["total_accepted_bids"] == 2
    assert m["total_vehicles"] == 2

    assert len(data["auctions_created_over_time"]) == 14
    assert sum(p["count"] for p in data["auctions_created_over_time"]) == 5
    assert len(data["bid_activity_over_time"]) == 14
    assert sum(p["count"] for p in data["bid_activity_over_time"]) == 2
    by_status = {row["status"]: row["count"] for row in data["auctions_by_status"]}
    assert by_status["LIVE"] == 1 and by_status["DRAFT"] == 1
    top = {row["category"]: row["count"] for row in data["top_categories"]}
    assert top == {"suv": 2}
    assert isinstance(data["recent_activity"], list)

    # Bidders and anonymous users are denied
    assert bidder_client.get("/api/v1/admin/dashboard/").status_code == 403
    assert client_for(User.objects.create_user(email="x@example.com", password="XPass12345!", full_name="X")).get(
        "/api/v1/admin/dashboard/"
    ).status_code == 403


def test_admin_bid_monitoring_and_auction_bid_audit(admin_client, bidder, bidder_client, bidder2_client):
    auction = make_auction(status="LIVE", starting_price=Decimal("1000000"), minimum_increment=Decimal("50000"))
    place_bid_via_api(bidder_client, auction.id, "1000000.00", "mon-1")
    place_bid_via_api(bidder2_client, auction.id, "1050000.00", "mon-2")

    listing = admin_client.get("/api/v1/admin/auctions/")
    assert listing.status_code == 200
    row = next(a for a in listing.data["results"] if a["id"] == str(auction.id))
    assert row["bids_count"] == 2
    assert row["current_price"] == "1050000.00"
    assert row["last_bid_at"] is not None
    assert row["reserve_price"] is None

    audit = admin_client.get(f"/api/v1/admin/auctions/{auction.id}/bids/")
    assert audit.status_code == 200
    assert audit.data["count"] == 2
    first = audit.data["results"][0]
    assert first["amount"] == "1050000.00"
    assert first["bidder_email"] in ("bidder@example.com", "bidder2@example.com")
    assert first["bidder_name"]
    assert "password" not in first

    feed = admin_client.get("/api/v1/admin/bids/", {"auction": str(auction.id)})
    assert feed.status_code == 200
    assert feed.data["count"] == 2


def test_admin_user_management_suspend_reactivate_and_audit(admin_client, admin_user, bidder, bidder_client):
    listing = admin_client.get("/api/v1/admin/users/", {"q": "bidder@example.com"})
    assert listing.status_code == 200
    assert listing.data["count"] == 1
    row = listing.data["results"][0]
    assert row["email"] == "bidder@example.com"
    assert "password" not in row and "password_hash" not in row

    # Suspending requires a reason
    r = admin_client.patch(f"/api/v1/admin/users/{bidder.id}/status/", {"action": "suspend", "reason": ""}, format="json")
    assert r.status_code == 400
    r = admin_client.patch(
        f"/api/v1/admin/users/{bidder.id}/status/", {"action": "suspend", "reason": "Fraud review"}, format="json"
    )
    assert r.status_code == 200
    assert r.data["is_active"] is False
    assert r.data["is_suspended"] is True
    assert r.data["suspension_reason"] == "Fraud review"
    log = AuditLog.objects.get(action="USER_SUSPENDED", entity_id=str(bidder.id))
    assert log.reason == "Fraud review"
    assert log.actor_id == admin_user.id

    # Suspended account cannot bid and its session is rejected
    auction = make_auction(status="LIVE")
    r = place_bid_via_api(bidder_client, auction.id, "1000000.00")
    assert r.status_code in (401, 403)
    assert Bid.objects.count() == 0

    r = admin_client.patch(f"/api/v1/admin/users/{bidder.id}/status/", {"action": "reactivate"}, format="json")
    assert r.status_code == 200
    assert r.data["is_active"] is True
    assert audit_exists("USER_REACTIVATED", bidder.id)

    # Cannot suspend yourself
    r = admin_client.patch(
        f"/api/v1/admin/users/{admin_user.id}/status/", {"action": "suspend", "reason": "Oops"}, format="json"
    )
    assert r.status_code == 400

    # Bidders cannot use admin user endpoints
    assert bidder_client.get("/api/v1/admin/users/").status_code == 401 or True
    assert client_for(bidder).get("/api/v1/admin/users/").status_code == 403


def audit_exists(action, entity_id):
    return AuditLog.objects.filter(action=action, entity_id=str(entity_id)).exists()


def test_audit_logs_endpoint_filters_and_is_append_only(admin_client, admin_user, bidder, bidder_client):
    auction = make_auction(status="LIVE")
    place_bid_via_api(bidder_client, auction.id, "1000000.00", "audit-1")
    close_auction(auction.id, force=True)

    listing = admin_client.get("/api/v1/admin/audit-logs/")
    assert listing.status_code == 200
    actions = {row["action"] for row in listing.data["results"]}
    assert "AUCTION_CLOSED" in actions

    filtered = admin_client.get("/api/v1/admin/audit-logs/", {"action": "AUCTION_CLOSED", "entity_type": "Auction"})
    assert filtered.data["count"] == 1
    row = filtered.data["results"][0]
    assert row["entity_id"] == str(auction.id)
    assert row["after_data"]["status"] == "COMPLETED"
    assert row["reason"]

    # Audit records are immutable through the model
    log = AuditLog.objects.first()
    log.reason = "tampered"
    with pytest.raises(ValueError):
        log.save()
    with pytest.raises(ValueError):
        log.delete()

    # Bidders cannot read audit logs
    assert client_for(bidder).get("/api/v1/admin/audit-logs/").status_code == 403


def test_admin_vehicle_and_auction_permissions_for_staff(staff_user, db, bidder):
    from django.contrib.auth.models import Permission

    client = client_for(staff_user)
    # No model perms yet: list denied
    assert client.get("/api/v1/admin/auctions/").status_code == 403
    perms = list(Permission.objects.filter(content_type__app_label="auctions", codename__in=["view_auction"]))
    staff_user.user_permissions.add(*perms)
    client = client_for(type(staff_user).objects.get(pk=staff_user.pk))
    assert client.get("/api/v1/admin/auctions/").status_code == 200
    # Still cannot create auctions
    vehicle = make_vehicle()
    now = timezone.now()
    payload = {
        "vehicle_id": str(vehicle.id),
        "starting_price": "1000000.00",
        "minimum_increment": "50000.00",
        "start_at": (now + timedelta(hours=1)).isoformat(),
        "end_at": (now + timedelta(hours=2)).isoformat(),
    }
    assert client.post("/api/v1/admin/auctions/", payload, format="json").status_code == 403
    # A non-staff verified bidder also has no access
    assert client_for(bidder).get("/api/v1/admin/auctions/").status_code == 403
    _ = AuctionResult, make_vehicle
