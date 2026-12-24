from django.conf import settings
from django.db import models
from django.db.models import Q

from common.models import UUIDModel


class Bid(UUIDModel):
    """An accepted bid. Accepted bids are immutable by design."""

    class Status(models.TextChoices):
        ACCEPTED = "ACCEPTED", "Accepted"

    auction = models.ForeignKey("auctions.Auction", on_delete=models.PROTECT, related_name="bids")
    bidder = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="bids")
    amount = models.DecimalField(max_digits=14, decimal_places=2)
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.ACCEPTED)
    idempotency_key = models.CharField(max_length=100, null=True, blank=True)
    request_metadata = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-amount", "-created_at"]
        constraints = [
            models.CheckConstraint(condition=Q(amount__gt=0), name="bid_amount_positive"),
            models.UniqueConstraint(
                fields=["auction", "amount"], name="unique_accepted_amount_per_auction"
            ),
            models.UniqueConstraint(
                fields=["bidder", "idempotency_key"],
                condition=Q(idempotency_key__isnull=False),
                name="unique_bidder_idempotency_key",
            ),
        ]
        indexes = [
            models.Index(fields=["auction", "-created_at"], name="bid_auction_created_idx"),
            models.Index(fields=["auction", "amount"], name="bid_auction_amount_idx"),
            models.Index(fields=["bidder", "-created_at"], name="bid_bidder_created_idx"),
        ]

    def save(self, *args, **kwargs):
        if not self._state.adding:
            raise ValueError("Accepted bids are immutable and cannot be modified.")
        return super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise ValueError("Accepted bids are immutable and cannot be deleted.")

    def __str__(self):
        return f"{self.amount} on {self.auction_id}"
