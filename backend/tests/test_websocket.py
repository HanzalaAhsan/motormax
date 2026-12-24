"""WebSocket tests using the real ASGI application, session auth and Redis channel layer."""
from datetime import timedelta
from decimal import Decimal

import pytest
from asgiref.sync import async_to_sync, sync_to_async
from channels.testing import WebsocketCommunicator
from django.conf import settings
from django.test import Client
from django.utils import timezone

from apps.auctions.models import Auction
from apps.bidding.services.close_auction import close_auction
from apps.bidding.services.place_bid import place_bid
from config.asgi import application
from tests.conftest import client_for
from tests.helpers import make_auction, place_bid_via_api

pytestmark = pytest.mark.django_db(transaction=True)

ORIGIN = "http://localhost:5173"


def session_cookie(user):
    client = Client()
    client.force_login(user)
    return client.cookies[settings.SESSION_COOKIE_NAME].value


def headers(user=None, cookie=None, origin=ORIGIN):
    h = [(b"origin", origin.encode()), (b"host", b"localhost")]
    if user is not None:
        cookie = session_cookie(user)
    if cookie:
        h.append((b"cookie", f"{settings.SESSION_COOKIE_NAME}={cookie}".encode()))
    return h


def ws_path(auction_id):
    return f"/ws/auctions/{auction_id}/"


async def receive_until(communicator, predicate, timeout=4.0):
    while True:
        message = await communicator.receive_json_from(timeout=timeout)
        if predicate(message):
            return message


async def collect(communicator, predicates, timeout=5.0):
    """Receive messages until every predicate matched once. Returns matched messages in arrival order."""
    remaining = list(predicates)
    matched = []
    while remaining:
        message = await communicator.receive_json_from(timeout=timeout)
        for predicate in list(remaining):
            if predicate(message):
                remaining.remove(predicate)
                matched.append(message)
                break
    return matched


async def drain(communicator, count=2, timeout=3.0):
    messages = []
    for _ in range(count):
        messages.append(await communicator.receive_json_from(timeout=timeout))
    return messages


def test_anonymous_connection_receives_state_and_can_ping(db):
    auction = make_auction(status="LIVE", starting_price=Decimal("2000000"))

    async def scenario():
        comm = WebsocketCommunicator(application, ws_path(auction.id), headers=headers())
        connected, _ = await comm.connect()
        assert connected
        state, status = await drain(comm, 2)
        assert state["type"] == "AUCTION_STATE"
        assert state["auction_id"] == str(auction.id)
        assert state["status"] == "LIVE"
        assert state["current_price"] == "2000000.00"
        assert state["minimum_next_bid"] == "2000000.00"
        assert state["server_time"].endswith("Z")
        assert state["ends_at"].endswith("Z")
        assert state["can_bid"] is False
        assert state["is_authenticated"] is False
        assert status["type"] == "CONNECTION_STATUS"

        await comm.send_json_to({"type": "PING"})
        pong = await comm.receive_json_from(timeout=3)
        assert pong["type"] == "PONG"
        assert pong["server_time"].endswith("Z")

        await comm.send_json_to({"type": "BID_REQUEST", "amount": "2000000.00"})
        rejected = await comm.receive_json_from(timeout=3)
        assert rejected["type"] == "BID_REJECTED"
        assert rejected["code"] == "USE_REST_ENDPOINT"

        await comm.send_json_to({"type": "RESYNC"})
        resync = await comm.receive_json_from(timeout=3)
        assert resync["type"] == "AUCTION_STATE"
        await comm.disconnect()

    async_to_sync(scenario)()


def test_websocket_authenticates_with_token_query_param_without_cookies(db, bidder):
    from rest_framework.test import APIClient

    auction = make_auction(status="LIVE")
    login_client = APIClient()
    login = login_client.post(
        "/api/v1/auth/login/", {"email": "bidder@example.com", "password": "BidderPass123!"}, format="json"
    )
    assert login.status_code == 200
    token = login.data["token"]

    async def scenario():
        comm = WebsocketCommunicator(
            application, f"{ws_path(auction.id)}?token={token}", headers=headers()
        )
        connected, _ = await comm.connect()
        assert connected
        state = await comm.receive_json_from(timeout=3)
        assert state["type"] == "AUCTION_STATE"
        assert state["is_authenticated"] is True
        assert state["can_bid"] is True
        await comm.disconnect()

    async_to_sync(scenario)()


def test_duplicate_auction_is_closed_with_4404(db):
    async def scenario():
        comm = WebsocketCommunicator(
            application, ws_path("00000000-0000-0000-0000-000000000000"), headers=headers()
        )
        connected, code = await comm.connect()
        assert connected is False
        assert code == 4404

    async_to_sync(scenario)()


def test_draft_auction_is_hidden_from_public_but_visible_to_admin(db, admin_user):
    draft = make_auction(status="DRAFT")
    admin_cookie = session_cookie(admin_user)

    async def scenario():
        anon = WebsocketCommunicator(application, ws_path(draft.id), headers=headers())
        connected, code = await anon.connect()
        assert connected is False
        assert code == 4404

        admin = WebsocketCommunicator(application, ws_path(draft.id), headers=headers(cookie=admin_cookie))
        connected, _ = await admin.connect()
        assert connected
        state = await admin.receive_json_from(timeout=3)
        assert state["type"] == "AUCTION_STATE"
        assert state["status"] == "DRAFT"
        await admin.disconnect()

    async_to_sync(scenario)()


def test_invalid_origin_is_rejected(db):
    auction = make_auction(status="LIVE")

    async def scenario():
        comm = WebsocketCommunicator(
            application, ws_path(auction.id), headers=headers(origin="http://evil.example")
        )
        connected, code = await comm.connect()
        assert connected is False
        assert code in (1000, 4403)

    async_to_sync(scenario)()


def test_suspended_user_websocket_is_rejected(db, bidder):
    auction = make_auction(status="LIVE")
    bidder.is_active = False
    bidder.suspended_at = timezone.now()
    bidder.save(update_fields=["is_active", "suspended_at"])
    cookie = session_cookie(bidder)

    async def scenario():
        comm = WebsocketCommunicator(application, ws_path(auction.id), headers=headers(cookie=cookie))
        connected, code = await comm.connect()
        assert connected is False
        assert code == 4403

    async_to_sync(scenario)()


def test_unverified_user_can_watch_but_cannot_bid(db, unverified_user):
    auction = make_auction(status="LIVE")
    cookie = session_cookie(unverified_user)

    async def scenario():
        comm = WebsocketCommunicator(application, ws_path(auction.id), headers=headers(cookie=cookie))
        connected, _ = await comm.connect()
        assert connected
        state = await comm.receive_json_from(timeout=3)
        assert state["is_authenticated"] is True
        assert state["can_bid"] is False
        await comm.disconnect()

    async_to_sync(scenario)()


def test_two_users_see_accepted_bid_without_refresh_and_private_outbid_isolation(
    bidder, bidder2, bidder3
):
    auction = make_auction(status="LIVE", starting_price=Decimal("1000000"), minimum_increment=Decimal("50000"))
    c1, c2, c3 = session_cookie(bidder), session_cookie(bidder2), session_cookie(bidder3)
    client1, client2 = client_for(bidder), client_for(bidder2)

    async def scenario():
        ws1 = WebsocketCommunicator(application, ws_path(auction.id), headers=headers(cookie=c1))
        ws2 = WebsocketCommunicator(application, ws_path(auction.id), headers=headers(cookie=c2))
        ws3 = WebsocketCommunicator(application, ws_path(auction.id), headers=headers(cookie=c3))
        for ws in (ws1, ws2, ws3):
            connected, _ = await ws.connect()
            assert connected
            state = await ws.receive_json_from(timeout=3)
            assert state["type"] == "AUCTION_STATE"
            await ws.receive_json_from(timeout=3)  # CONNECTION_STATUS

        # Bidder 1 places the first bid through the REST endpoint
        response = await sync_to_async(place_bid_via_api)(client1, auction.id, "1000000.00", "ws-bid-1")
        assert response.status_code == 201, response.data
        bid_id = response.data["bid"]["id"]

        first_bid_event = lambda m: m["type"] == "BID_ACCEPTED" and m["bid"]["id"] == bid_id  # noqa: E731
        ws1_first = await collect(
            ws1,
            [
                first_bid_event,
                lambda m: m["type"] == "NOTIFICATION" and m["notification_type"] == "BID_ACCEPTED",
            ],
        )
        for ws in (ws2, ws3):
            event = await receive_until(ws, first_bid_event)
            assert event["auction_id"] == str(auction.id)
            assert event["bid"]["amount"] == "1000000.00"
            assert event["bid"]["display_name"].startswith("Bidder***")
            assert event["current_price"] == "1000000.00"
            assert event["minimum_next_bid"] == "1050000.00"
            assert event["ends_at"].endswith("Z")
            # No private bidder information in public broadcasts
            raw = str(event)
            assert bidder.email not in raw
            assert bidder.full_name not in raw
            assert str(bidder.id) not in raw
        ws1_event = next(m for m in ws1_first if m["type"] == "BID_ACCEPTED")
        assert ws1_event["bid"]["id"] == bid_id
        assert bidder.email not in str(ws1_event)

        # Bidder 2 outbids: everyone gets BID_ACCEPTED, only bidder 1 gets private outbid events
        response = await sync_to_async(place_bid_via_api)(client2, auction.id, "1050000.00", "ws-bid-2")
        assert response.status_code == 201, response.data

        second_bid_event = lambda m: m["type"] == "BID_ACCEPTED" and m["current_price"] == "1050000.00"  # noqa: E731
        ws1_second = await collect(
            ws1,
            [
                second_bid_event,
                lambda m: m["type"] == "OUTBID_NOTIFICATION",
                lambda m: m["type"] == "NOTIFICATION" and m["notification_type"] == "OUTBID",
            ],
        )
        public_second = next(m for m in ws1_second if m["type"] == "BID_ACCEPTED")
        assert public_second["minimum_next_bid"] == "1100000.00"
        private_outbid = next(m for m in ws1_second if m["type"] == "OUTBID_NOTIFICATION")
        assert private_outbid["auction_id"] == str(auction.id)
        assert private_outbid["current_price"] == "1050000.00"
        assert private_outbid["minimum_next_bid"] == "1100000.00"
        notification = next(m for m in ws1_second if m["type"] == "NOTIFICATION")
        assert notification["auction_id"] == str(auction.id)

        # Everyone receives the public bid; bidder 2 also gets their own private notification
        ws2_second = await collect(
            ws2,
            [
                second_bid_event,
                lambda m: m["type"] == "NOTIFICATION"
                and m["notification_type"] == "BID_ACCEPTED"
                and m["auction_id"] == str(auction.id),
            ],
        )
        assert {m["type"] for m in ws2_second} == {"BID_ACCEPTED", "NOTIFICATION"}
        ws3_second = await receive_until(ws3, second_bid_event)
        assert ws3_second["bid"]["amount"] == "1050000.00"

        # Bidder 3 and bidder 2 never receive bidder 1's private outbid events
        assert await ws3.receive_nothing(timeout=0.5)
        assert await ws2.receive_nothing(timeout=0.4)

        for ws in (ws1, ws2, ws3):
            await ws.disconnect()

    async_to_sync(scenario)()


def test_reconnect_recovers_authoritative_state_matching_rest(bidder, bidder2):
    auction = make_auction(status="LIVE", starting_price=Decimal("1000000"), minimum_increment=Decimal("50000"))
    c1, c2 = session_cookie(bidder), session_cookie(bidder2)
    client1, client2 = client_for(bidder), client_for(bidder2)

    async def scenario():
        ws1 = WebsocketCommunicator(application, ws_path(auction.id), headers=headers(cookie=c1))
        connected, _ = await ws1.connect()
        assert connected
        first_state = await ws1.receive_json_from(timeout=3)
        assert first_state["current_price"] == "1000000.00"
        await ws1.receive_json_from(timeout=3)
        await ws1.disconnect()

        # While bidder 1 is offline, two bids arrive
        async def place(client, amount, key):
            response = await sync_to_async(place_bid_via_api)(client, auction.id, amount, key)
            assert response.status_code == 201, response.data
            return response

        await place(client1, "1000000.00", "offline-1")
        await place(client2, "1050000.00", "offline-2")

        # Reconnect: socket state matches REST state
        ws1 = WebsocketCommunicator(application, ws_path(auction.id), headers=headers(cookie=c1))
        connected, _ = await ws1.connect()
        assert connected
        recovered = await ws1.receive_json_from(timeout=3)
        rest = await sync_to_async(client1.get)(f"/api/v1/auctions/{auction.id}/")
        assert rest.status_code == 200
        assert recovered["type"] == "AUCTION_STATE"
        assert recovered["current_price"] == "1050000.00" == rest.data["current_price"]
        assert recovered["minimum_next_bid"] == "1100000.00" == rest.data["minimum_next_bid"]
        assert recovered["ends_at"] == rest.data["effective_end_at"]
        assert recovered["status"] == rest.data["status"] == "LIVE"
        assert recovered["server_time"].endswith("Z")
        await ws1.disconnect()

    async_to_sync(scenario)()


def test_anti_sniping_extension_and_start_events_are_broadcast(bidder):
    auction = make_auction(
        status="LIVE",
        # Wide window (60s) so slow CI/Redis startup never lets the auction expire mid-test.
        end_delta=timedelta(seconds=60),
        extension_seconds=60,
        maximum_extensions=2,
    )
    cookie = session_cookie(bidder)
    client = client_for(bidder)

    async def scenario():
        ws = WebsocketCommunicator(application, ws_path(auction.id), headers=headers(cookie=cookie))
        connected, _ = await ws.connect()
        assert connected
        await ws.receive_json_from(timeout=3)
        await ws.receive_json_from(timeout=3)

        response = await sync_to_async(place_bid_via_api)(client, auction.id, "1000000.00", "extend-ws")
        assert response.status_code == 201, response.data
        assert response.data["extended"] is True

        # BID_ACCEPTED and AUCTION_EXTENDED are independent group broadcasts and may
        # arrive in either order; collect both without assuming a sequence.
        events = await collect(
            ws,
            [
                lambda m: m["type"] == "BID_ACCEPTED",
                lambda m: m["type"] == "AUCTION_EXTENDED",
            ],
        )
        bid_event = next(m for m in events if m["type"] == "BID_ACCEPTED")
        extended = next(m for m in events if m["type"] == "AUCTION_EXTENDED")
        assert extended["auction_id"] == str(auction.id)
        assert extended["extension_seconds"] == 60
        # BID_ACCEPTED already carries the extended end time; AUCTION_EXTENDED reports the change
        assert extended["ends_at"] == bid_event["ends_at"]
        assert extended["previous_ends_at"] != extended["ends_at"]
        assert extended["extension_count"] == 1
        extension_count = await sync_to_async(
            lambda: Auction.objects.get(pk=auction.id).extension_count
        )()
        assert extension_count == 1
        await ws.disconnect()

    async_to_sync(scenario)()


def test_lazy_start_broadcasts_auction_started_then_bid(bidder):
    auction = make_auction(status="UPCOMING", start_delta=timedelta(seconds=-2), end_delta=timedelta(hours=1))
    cookie = session_cookie(bidder)
    client = client_for(bidder)

    async def scenario():
        ws = WebsocketCommunicator(application, ws_path(auction.id), headers=headers(cookie=cookie))
        connected, _ = await ws.connect()
        assert connected
        state = await ws.receive_json_from(timeout=3)
        assert state["status"] == "UPCOMING"
        await ws.receive_json_from(timeout=3)

        response = await sync_to_async(place_bid_via_api)(client, auction.id, "1000000.00", "started-ws")
        assert response.status_code == 201, response.data
        started = await receive_until(ws, lambda m: m["type"] == "AUCTION_STARTED")
        assert started["status"] == "LIVE"
        bid_event = await receive_until(ws, lambda m: m["type"] == "BID_ACCEPTED")
        assert bid_event["current_price"] == "1000000.00"
        await ws.disconnect()

    async_to_sync(scenario)()


def test_cancelled_and_ended_events_are_broadcast(db, admin_user, bidder):
    cancelled_auction = make_auction(status="UPCOMING")
    ending_auction = make_auction(status="LIVE", starting_price=Decimal("1000000"))
    admin_cookie = session_cookie(admin_user)
    bidder_cookie = session_cookie(bidder)
    admin_client = client_for(admin_user)
    bidder_client = client_for(bidder)

    async def scenario():
        ws_cancel = WebsocketCommunicator(application, ws_path(cancelled_auction.id), headers=headers(cookie=admin_cookie))
        connected, _ = await ws_cancel.connect()
        assert connected
        await ws_cancel.receive_json_from(timeout=3)
        await ws_cancel.receive_json_from(timeout=3)

        r = await sync_to_async(admin_client.post)(
            f"/api/v1/admin/auctions/{cancelled_auction.id}/cancel/", {"reason": "Withdrawn by owner"}, format="json"
        )
        assert r.status_code == 200, r.data
        cancel_event = await receive_until(ws_cancel, lambda m: m["type"] == "AUCTION_CANCELLED")
        assert cancel_event["status"] == "CANCELLED"
        assert cancel_event["reason"] == "Withdrawn by owner"
        await ws_cancel.disconnect()

        ws_end = WebsocketCommunicator(application, ws_path(ending_auction.id), headers=headers(cookie=bidder_cookie))
        connected, _ = await ws_end.connect()
        assert connected
        await ws_end.receive_json_from(timeout=3)
        await ws_end.receive_json_from(timeout=3)

        r = await sync_to_async(place_bid_via_api)(bidder_client, ending_auction.id, "1000000.00", "end-ws")
        assert r.status_code == 201
        await receive_until(ws_end, lambda m: m["type"] == "BID_ACCEPTED")

        def do_close():
            past = timezone.now() - timedelta(seconds=1)
            Auction.objects.filter(pk=ending_auction.id).update(end_at=past, effective_end_at=past)
            return close_auction(ending_auction.id, reason="SCHEDULED", force=True)

        _, created = await sync_to_async(do_close)()
        assert created is True
        ended = await receive_until(ws_end, lambda m: m["type"] == "AUCTION_ENDED")
        assert ended["status"] == "COMPLETED"
        assert ended["result_status"] == "SOLD"
        await ws_end.disconnect()

    async_to_sync(scenario)()


def test_bid_rejected_events_are_not_broadcast_to_other_participants(bidder, bidder2):
    auction = make_auction(status="LIVE", starting_price=Decimal("1000000"), minimum_increment=Decimal("50000"))
    c1, c2 = session_cookie(bidder), session_cookie(bidder2)
    client1, client2 = client_for(bidder), client_for(bidder2)

    async def scenario():
        ws1 = WebsocketCommunicator(application, ws_path(auction.id), headers=headers(cookie=c1))
        ws2 = WebsocketCommunicator(application, ws_path(auction.id), headers=headers(cookie=c2))
        for ws in (ws1, ws2):
            connected, _ = await ws.connect()
            assert connected
            await ws.receive_json_from(timeout=3)
            await ws.receive_json_from(timeout=3)

        await sync_to_async(place_bid_via_api)(client1, auction.id, "1000000.00", "rej-1")
        await collect(
            ws1,
            [
                lambda m: m["type"] == "BID_ACCEPTED",
                lambda m: m["type"] == "NOTIFICATION" and m["notification_type"] == "BID_ACCEPTED",
            ],
        )
        await receive_until(ws2, lambda m: m["type"] == "BID_ACCEPTED")

        rejected = await sync_to_async(place_bid_via_api)(client2, auction.id, "1000000.00", "rej-2")
        assert rejected.status_code == 409
        assert rejected.data["code"] == "BID_TOO_LOW"
        # A rejected REST bid produces no socket broadcast
        assert await ws1.receive_nothing(timeout=0.5)
        assert await ws2.receive_nothing(timeout=0.5)
        await ws1.disconnect()
        await ws2.disconnect()

    async_to_sync(scenario)()
