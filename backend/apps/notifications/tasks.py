import logging

from celery import shared_task

from apps.notifications.models import Notification
from apps.notifications.services.dispatch import send_email

logger = logging.getLogger(__name__)


@shared_task(bind=True, autoretry_for=(Exception,), retry_backoff=True, retry_backoff_max=300, max_retries=4)
def send_notification_email_task(self, notification_id):
    try:
        notification = Notification.objects.select_related("user").get(pk=notification_id)
    except Notification.DoesNotExist:
        return "skipped"
    body = f"{notification.title}\n\n{notification.message}\n\nOpen MotorMax Auctions to review your account."
    send_email(notification.user.email, notification.title, body)
    return "sent"


@shared_task(bind=True, autoretry_for=(Exception,), retry_backoff=True, retry_backoff_max=300, max_retries=4)
def send_transactional_email_task(self, to_email, subject, body):
    send_email(to_email, subject, body)
    return "sent"
