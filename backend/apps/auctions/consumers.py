"""WebSocket consumer for live auction rooms.

Public events go to the auction group; private notifications go only to the
owning user's group. Bids are never accepted over the socket: clients must
POST to the REST bid endpoint, which is server-authoritative.
"""
from urllib.parse import parse_qs

from channels.db import database_sync_to_async
from channels.generic.websocket import AsyncJsonWebsocketConsumer
from django.utils import timezone

from apps.auctions.models import Auction, AuctionParticipant
from apps.auctions.services.events import auction_state_payload
from common.realtime import auction_group_name, user_group_name
from common.utilities import iso_z


@database_sync_to_async
def _user_from_token(token_key):
    """Resolve a user from the DRF auth token sent as `?token=` on the socket.

    Browsers that block cross-site cookies (mobile Safari/Chrome) cannot send
    the session cookie to the API hostname, so the WebSocket authenticates with
    the same token used for REST calls.
    """
    from rest_framework.authtoken.models import Token

    token = Token.objects.select_related("user").filter(key=token_key).first()
    return token.user if token is not None else None


@database_sync_to_async
def _load_connection_context(user, auction_id):
    from django.contrib.auth.models import AnonymousUser

    result = {
        "auction_id": str(auction_id),
        "exists": False,
        "status": None,
        "is_admin": False,
        "user_id": None,
        "user_active": False,
        "email_verified": False,
        "authenticated": False,
        "state": None,
        "group": auction_group_name(auction_id),
        "user_group": None,
    }
    is_authenticated = bool(user is not None and not isinstance(user, AnonymousUser) and user.is_authenticated)
    if is_authenticated:
        result["authenticated"] = True
        result["user_id"] = str(user.id)
        result["user_active"] = bool(user.is_active and user.suspended_at is None)
        result["email_verified"] = bool(user.is_email_verified)
        result["is_admin"] = bool(user.is_active and user.is_staff)
        if result["user_active"]:
            result["user_group"] = user_group_name(user.id)
    auction = (
        Auction.objects.select_related("vehicle")
        .prefetch_related("vehicle__images")
        .filter(pk=auction_id)
        .first()
    )
    if auction is None:
        return result
    if auction.status == Auction.Status.DRAFT and not result["is_admin"]:
        return result
    result["exists"] = True
    result["status"] = auction.status
    participants_count = AuctionParticipant.objects.filter(auction=auction).count()
    result["state"] = auction_state_payload(auction, participants_count=participants_count)
    result["state"]["can_bid"] = bool(
        result["user_id"] and result["user_active"] and result["email_verified"] and auction.status == Auction.Status.LIVE
    )
    result["state"]["is_authenticated"] = bool(result["user_id"])
    return result


class AuctionConsumer(AsyncJsonWebsocketConsumer):
    async def connect(self):
        self.auction_id = str(self.scope["url_route"]["kwargs"]["auction_id"])
        user = self.scope.get("user")
        query = parse_qs((self.scope.get("query_string") or b"").decode("utf-8"))
        token_key = (query.get("token") or [None])[0]
        if token_key:
            token_user = await _user_from_token(token_key)
            if token_user is not None:
                user = token_user
        self.ws_user = user
        ctx = await _load_connection_context(user, self.auction_id)
        if ctx["authenticated"] and not ctx["user_active"]:
            # Suspended accounts may not hold auction connections.
            await self.close(code=4403)
            return
        if not ctx["exists"]:
            await self.close(code=4404)
            return
        self.ctx = ctx
        self.live_group = ctx["group"]
        self.user_group = ctx["user_group"]
        await self.channel_layer.group_add(self.live_group, self.channel_name)
        if self.user_group:
            await self.channel_layer.group_add(self.user_group, self.channel_name)
        await self.accept()
        await self.send_json(ctx["state"])
        await self.send_json(
            {
                "type": "CONNECTION_STATUS",
                "status": "connected",
                "auction_id": self.auction_id,
                "server_time": iso_z(timezone.now()),
            }
        )

    async def disconnect(self, code):
        live_group = getattr(self, "live_group", None)
        user_group = getattr(self, "user_group", None)
        if live_group:
            await self.channel_layer.group_discard(live_group, self.channel_name)
        if user_group:
            await self.channel_layer.group_discard(user_group, self.channel_name)

    async def receive_json(self, content, **kwargs):
        if not isinstance(content, dict):
            return
        message_type = content.get("type")
        if message_type == "PING":
            await self.send_json(
                {"type": "PONG", "auction_id": self.auction_id, "server_time": iso_z(timezone.now())}
            )
        elif message_type in ("RESYNC", "GET_STATE"):
            # Authoritative state recovery over the socket; REST remains the
            # primary recovery source after reconnects.
            ctx = await _load_connection_context(getattr(self, "ws_user", None), self.auction_id)
            if ctx["state"]:
                await self.send_json(ctx["state"])
        elif message_type == "BID_REQUEST":
            await self.send_json(
                {
                    "type": "BID_REJECTED",
                    "auction_id": self.auction_id,
                    "code": "USE_REST_ENDPOINT",
                    "message": "Bids must be submitted through the REST API so they can be validated atomically.",
                    "server_time": iso_z(timezone.now()),
                }
            )
        else:
            await self.send_json(
                {
                    "type": "ERROR",
                    "code": "UNKNOWN_MESSAGE",
                    "message": "Unsupported message type.",
                    "server_time": iso_z(timezone.now()),
                }
            )

    async def auction_event(self, event):
        await self.send_json(event["payload"])

    async def user_event(self, event):
        await self.send_json(event["payload"])
