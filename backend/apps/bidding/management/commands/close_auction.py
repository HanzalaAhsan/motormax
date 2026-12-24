from django.core.management.base import BaseCommand

from apps.bidding.services.close_auction import finalize_auction_locked
from apps.auctions.models import Auction
from django.db import transaction


class Command(BaseCommand):
    help = "Force-finalize a single auction by id (uses reserve rules and winner determination)."

    def add_arguments(self, parser):
        parser.add_argument("auction_id", help="Auction UUID")

    def handle(self, *args, **options):
        with transaction.atomic():
            try:
                auction = Auction.objects.select_for_update().get(pk=options["auction_id"])
            except Auction.DoesNotExist:
                self.stderr.write(self.style.ERROR("Auction not found."))
                return
            auction, created = finalize_auction_locked(auction, reason="MANUAL_COMMAND", force=True)
        self.stdout.write(self.style.SUCCESS(f"Auction {auction.id}: status={auction.status} created={created}"))
