import logging

from celery import shared_task

from apps.auctions.services import lifecycle
from apps.bidding.services.close_auction import finalize_auction_locked
from django.db import transaction
from apps.auctions.models import Auction

logger = logging.getLogger(__name__)


@shared_task(ignore_result=False)
def process_due_auctions_task():
    result = lifecycle.process_due_auctions()
    if result["started"] or result["closed"]:
        logger.info("Due auction scan: %s", result)
    return result


@shared_task(ignore_result=False)
def send_start_reminders_task():
    return lifecycle.send_start_reminders()


@shared_task(ignore_result=False)
def start_auction_task(auction_id):
    return lifecycle.start_auction(auction_id)


@shared_task(ignore_result=False)
def close_auction_task(auction_id):
    with transaction.atomic():
        try:
            auction = Auction.objects.select_for_update().get(pk=auction_id)
        except Auction.DoesNotExist:
            return {"closed": False, "reason": "not_found"}
        auction, created = finalize_auction_locked(auction, reason="SCHEDULED", force=False)
    return {"closed": created, "status": auction.status}
