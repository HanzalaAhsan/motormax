from django.conf import settings
from django.db import models
from django.db.models import F, Q

from common.models import TimeStampedModel, UUIDModel


class Auction(UUIDModel, TimeStampedModel):
    class Status(models.TextChoices):
        DRAFT = "DRAFT", "Draft"
        UPCOMING = "UPCOMING", "Upcoming"
        LIVE = "LIVE", "Live"
        COMPLETED = "COMPLETED", "Completed"
        CANCELLED = "CANCELLED", "Cancelled"
        UNSOLD = "UNSOLD", "Unsold"

    PUBLIC_STATUSES = ("UPCOMING", "LIVE", "COMPLETED", "CANCELLED", "UNSOLD")
    ENDED_STATUSES = ("COMPLETED", "CANCELLED", "UNSOLD")

    vehicle = models.ForeignKey("vehicles.Vehicle", on_delete=models.PROTECT, related_name="auctions")
    title = models.CharField(max_length=220, blank=True, default="")
    description = models.TextField(blank=True, default="")
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.DRAFT, db_index=True)
    currency = models.CharField(max_length=3, default="PKR")
    starting_price = models.DecimalField(max_digits=14, decimal_places=2)
    current_price = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    minimum_increment = models.DecimalField(max_digits=14, decimal_places=2, default=1000)
    reserve_price = models.DecimalField(max_digits=14, decimal_places=2, null=True, blank=True)
    start_at = models.DateTimeField(db_index=True)
    end_at = models.DateTimeField(db_index=True)
    effective_end_at = models.DateTimeField(db_index=True)
    anti_sniping_enabled = models.BooleanField(default=True)
    extension_seconds = models.PositiveIntegerField(default=30)
    maximum_extensions = models.PositiveIntegerField(null=True, blank=True)
    extension_count = models.PositiveIntegerField(default=0)
    is_featured = models.BooleanField(default=False)
    terms_version = models.CharField(max_length=40, default="v1")

    # Cached projection of the highest accepted bid, updated transactionally
    # with every accepted bid. Not a database FK to avoid a circular dependency
    # between auctions and bidding; the bids table remains canonical.
    current_highest_bid_id = models.UUIDField(null=True, blank=True)
    bids_count = models.PositiveIntegerField(default=0)

    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="auctions_created"
    )
    published_at = models.DateTimeField(null=True, blank=True)
    closed_at = models.DateTimeField(null=True, blank=True)
    start_reminder_sent_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]
        constraints = [
            models.CheckConstraint(condition=Q(starting_price__gt=0), name="auction_starting_price_positive"),
            models.CheckConstraint(condition=Q(minimum_increment__gt=0), name="auction_increment_positive"),
            models.CheckConstraint(condition=Q(current_price__gte=0), name="auction_current_price_non_negative"),
            models.CheckConstraint(
                condition=Q(reserve_price__isnull=True) | Q(reserve_price__gte=F("starting_price")),
                name="auction_reserve_gte_starting",
            ),
            models.CheckConstraint(condition=Q(end_at__gt=F("start_at")), name="auction_end_after_start"),
            models.CheckConstraint(
                condition=Q(effective_end_at__gte=F("end_at")), name="auction_effective_end_gte_end"
            ),
            models.CheckConstraint(condition=Q(extension_seconds__gt=0), name="auction_extension_positive"),
        ]
        indexes = [
            models.Index(fields=["status", "effective_end_at"], name="auction_status_end_idx"),
            models.Index(fields=["status", "start_at"], name="auction_status_start_idx"),
            models.Index(fields=["status", "is_featured"], name="auction_status_featured_idx"),
        ]

    def __str__(self):
        return self.title or f"Auction {self.id}"

    def save(self, *args, **kwargs):
        if not self.title and self.vehicle_id:
            try:
                self.title = self.vehicle.display_title
            except Exception:  # pragma: no cover
                pass
        if not self.effective_end_at:
            self.effective_end_at = self.end_at
        if not self.current_price:
            self.current_price = self.starting_price
        return super().save(*args, **kwargs)

    @property
    def has_accepted_bids(self):
        return bool(self.current_highest_bid_id and self.bids_count > 0)

    @property
    def minimum_next_bid(self):
        from decimal import Decimal

        if self.has_accepted_bids:
            return self.current_price + self.minimum_increment
        return self.starting_price

    @property
    def is_live(self):
        return self.status == self.Status.LIVE

    @property
    def is_ended(self):
        return self.status in self.ENDED_STATUSES

    @property
    def can_extend(self):
        if not self.anti_sniping_enabled:
            return False
        if self.maximum_extensions is None:
            return True
        return self.extension_count < self.maximum_extensions


class AuctionParticipant(UUIDModel):
    auction = models.ForeignKey(Auction, on_delete=models.CASCADE, related_name="participants")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="auction_participations")
    joined_at = models.DateTimeField(auto_now_add=True)
    last_seen_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-joined_at"]
        constraints = [
            models.UniqueConstraint(fields=["auction", "user"], name="unique_auction_participant"),
        ]
        indexes = [models.Index(fields=["user", "-joined_at"], name="participant_user_idx")]

    def __str__(self):
        return f"{self.user_id} in {self.auction_id}"


class AuctionResult(UUIDModel):
    class ResultStatus(models.TextChoices):
        SOLD = "SOLD", "Sold"
        UNSOLD_NO_BIDS = "UNSOLD_NO_BIDS", "Unsold - no bids"
        UNSOLD_RESERVE_NOT_MET = "UNSOLD_RESERVE_NOT_MET", "Unsold - reserve not met"
        CANCELLED = "CANCELLED", "Cancelled"

    auction = models.OneToOneField(Auction, on_delete=models.CASCADE, related_name="result")
    winner = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="won_auctions"
    )
    winning_bid = models.OneToOneField(
        "bidding.Bid", on_delete=models.PROTECT, null=True, blank=True, related_name="won_result"
    )
    final_amount = models.DecimalField(max_digits=14, decimal_places=2, null=True, blank=True)
    result_status = models.CharField(max_length=32, choices=ResultStatus.choices)
    finalized_at = models.DateTimeField()
    finalization_reason = models.CharField(max_length=255, blank=True, default="")

    class Meta:
        ordering = ["-finalized_at"]

    def __str__(self):
        return f"{self.auction_id}: {self.result_status}"
