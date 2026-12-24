from django.conf import settings
from django.db import models

from common.models import UUIDModel


class Notification(UUIDModel):
    class Type(models.TextChoices):
        OUTBID = "OUTBID", "Outbid"
        BID_ACCEPTED = "BID_ACCEPTED", "Bid accepted"
        AUCTION_STARTING_SOON = "AUCTION_STARTING_SOON", "Auction starting soon"
        AUCTION_STARTED = "AUCTION_STARTED", "Auction started"
        AUCTION_ENDED = "AUCTION_ENDED", "Auction ended"
        AUCTION_WON = "AUCTION_WON", "Auction won"
        AUCTION_LOST = "AUCTION_LOST", "Auction lost"
        AUCTION_UNSOLD = "AUCTION_UNSOLD", "Auction unsold"
        AUCTION_CANCELLED = "AUCTION_CANCELLED", "Auction cancelled"
        SYSTEM = "SYSTEM", "System"

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="notifications")
    auction = models.ForeignKey(
        "auctions.Auction", on_delete=models.SET_NULL, null=True, blank=True, related_name="notifications"
    )
    type = models.CharField(max_length=40, choices=Type.choices, db_index=True)
    title = models.CharField(max_length=200)
    message = models.TextField()
    is_read = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    read_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["user", "is_read", "-created_at"], name="notif_user_read_idx"),
        ]

    def __str__(self):
        return f"{self.type} -> {self.user_id}"
