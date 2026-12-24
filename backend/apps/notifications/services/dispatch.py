"""Notification creation and delivery (in-app durable record + realtime push + email)."""
import logging

from django.conf import settings
from django.db import transaction
from django.utils import timezone

from common.background import delay_safely
from common.realtime import broadcast_user
from common.utilities import iso_z
from apps.notifications.models import Notification

logger = logging.getLogger(__name__)

PREFERENCE_MAP = {
    Notification.Type.OUTBID: "notify_outbid",
    Notification.Type.BID_ACCEPTED: "notify_bid_accepted",
    Notification.Type.AUCTION_STARTING_SOON: "notify_auction_start",
    Notification.Type.AUCTION_STARTED: "notify_auction_start",
    Notification.Type.AUCTION_ENDED: "notify_results",
    Notification.Type.AUCTION_WON: "notify_results",
    Notification.Type.AUCTION_LOST: "notify_results",
    Notification.Type.AUCTION_UNSOLD: "notify_results",
    Notification.Type.AUCTION_CANCELLED: "notify_results",
}


def notification_payload(notification):
    return {
        "id": str(notification.id),
        "type": "NOTIFICATION",
        "notification_type": notification.type,
        "title": notification.title,
        "message": notification.message,
        "auction_id": str(notification.auction_id) if notification.auction_id else None,
        "is_read": notification.is_read,
        "created_at": iso_z(notification.created_at),
    }


def send_notification(notification_id):
    """Publish a stored notification to the owning user's private WS group."""
    try:
        notification = Notification.objects.get(pk=notification_id)
    except Notification.DoesNotExist:  # pragma: no cover
        return
    broadcast_user(notification.user_id, notification_payload(notification))


def create_notification(*, user, type, title, message, auction=None, respect_preferences=True, send_email=True):
    """Create a durable notification and schedule delivery after commit."""
    if user is None:
        return None
    if respect_preferences:
        pref = PREFERENCE_MAP.get(type)
        if pref and not getattr(user, pref, True):
            return None
    notification = Notification.objects.create(
        user=user, auction=auction, type=type, title=title, message=message
    )
    notification_id = notification.id
    transaction.on_commit(lambda: send_notification(notification_id))
    if send_email and getattr(user, "email", None):
        from apps.notifications.tasks import send_notification_email_task

        transaction.on_commit(lambda: delay_safely(send_notification_email_task, str(notification_id)))
    return notification


def unread_count(user):
    return Notification.objects.filter(user=user, is_read=False).count()


def mark_read(notification, user=None):
    if user is not None and notification.user_id != user.id:
        return None
    if not notification.is_read:
        notification.is_read = True
        notification.read_at = timezone.now()
        notification.save(update_fields=["is_read", "read_at"])
    return notification


def mark_all_read(user):
    return Notification.objects.filter(user=user, is_read=False).update(is_read=True, read_at=timezone.now())


def send_email(to_email, subject, body):
    from django.core.mail import send_mail

    send_mail(subject, body, settings.DEFAULT_FROM_EMAIL, [to_email], fail_silently=False)
