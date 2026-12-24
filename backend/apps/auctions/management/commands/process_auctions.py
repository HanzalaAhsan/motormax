from django.core.management.base import BaseCommand

from apps.auctions.services.lifecycle import process_due_auctions, send_start_reminders


class Command(BaseCommand):
    help = "Run the idempotent auction lifecycle recovery scan (start due auctions, close overdue auctions)."

    def add_arguments(self, parser):
        parser.add_argument("--reminders", action="store_true", help="Also send auction start reminders.")

    def handle(self, *args, **options):
        result = process_due_auctions()
        self.stdout.write(self.style.SUCCESS(f"Processed due auctions: {result}"))
        if options["reminders"]:
            sent = send_start_reminders()
            self.stdout.write(self.style.SUCCESS(f"Start reminders sent: {sent}"))
