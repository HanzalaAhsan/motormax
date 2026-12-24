from django.contrib.auth import get_user_model
from django.contrib.auth.models import Permission
from django.core.management.base import BaseCommand, CommandError

ADMIN_MODELS = [
    ("accounts", "user"),
    ("vehicles", "vehicle"),
    ("vehicles", "vehicleimage"),
    ("auctions", "auction"),
    ("auctions", "auctionparticipant"),
    ("auctions", "auctionresult"),
    ("bidding", "bid"),
    ("notifications", "notification"),
    ("watchlist", "watchlistitem"),
    ("audit", "auditlog"),
]


class Command(BaseCommand):
    help = "Grant platform administrator role (is_staff + all domain model permissions) to a user by email."

    def add_arguments(self, parser):
        parser.add_argument("email")

    def handle(self, *args, **options):
        User = get_user_model()
        user = User.objects.filter(email__iexact=options["email"]).first()
        if user is None:
            raise CommandError("User not found.")
        user.is_staff = True
        user.save(update_fields=["is_staff"])
        perms = []
        for app_label, model in ADMIN_MODELS:
            perms.extend(Permission.objects.filter(content_type__app_label=app_label, content_type__model=model))
        user.user_permissions.add(*perms)
        self.stdout.write(self.style.SUCCESS(f"Administrator permissions granted to {user.email} ({len(perms)} permissions)."))
