from django.conf import settings
from django.db import models

from common.models import UUIDModel


class WatchlistItem(UUIDModel):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="watchlist_items")
    auction = models.ForeignKey("auctions.Auction", on_delete=models.CASCADE, related_name="watchlist_items")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(fields=["user", "auction"], name="unique_watchlist_user_auction"),
        ]
        indexes = [models.Index(fields=["user", "-created_at"], name="watchlist_user_idx")]

    def __str__(self):
        return f"{self.user_id} watches {self.auction_id}"
