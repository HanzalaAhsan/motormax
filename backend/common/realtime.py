"""Channel-layer helpers shared by services and the WebSocket consumer."""
import logging
import uuid

from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer

logger = logging.getLogger(__name__)


def _hex(value):
    return uuid.UUID(str(value)).hex


def auction_group_name(auction_id):
    return f"auction_{_hex(auction_id)}"


def user_group_name(user_id):
    return f"user_{_hex(user_id)}"


def send_to_group(group, handler, payload):
    """Best-effort publish to a Channels group.

    Callers must invoke this after the database transaction commits (or from
    an on_commit callback). Failures are logged but never break the request:
    PostgreSQL remains the source of truth and clients can recover via REST.
    """
    try:
        channel_layer = get_channel_layer()
        if channel_layer is None:
            return
        async_to_sync(channel_layer.group_send)(group, {"type": handler, "payload": payload})
    except Exception:  # pragma: no cover - channel layer outage
        logger.exception("Failed to publish %s to group %s", handler, group)


def broadcast_auction(auction_id, payload):
    send_to_group(auction_group_name(auction_id), "auction.event", payload)


def broadcast_user(user_id, payload):
    send_to_group(user_group_name(user_id), "user.event", payload)
