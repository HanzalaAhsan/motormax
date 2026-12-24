import uuid

from django.contrib.auth.models import AbstractBaseUser, PermissionsMixin
from django.db import models
from django.utils import timezone

from common.models import TimeStampedModel
from .managers import UserManager


class User(AbstractBaseUser, PermissionsMixin, TimeStampedModel):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    email = models.EmailField(unique=True)
    full_name = models.CharField(max_length=150)
    phone_number = models.CharField(max_length=32, blank=True, default="")
    is_active = models.BooleanField(default=True)
    is_email_verified = models.BooleanField(default=False)
    is_staff = models.BooleanField(default=False)
    suspended_at = models.DateTimeField(null=True, blank=True)
    suspension_reason = models.TextField(blank=True, default="")

    # Notification preferences
    notify_outbid = models.BooleanField(default=True)
    notify_bid_accepted = models.BooleanField(default=True)
    notify_auction_start = models.BooleanField(default=True)
    notify_results = models.BooleanField(default=True)

    date_joined = models.DateTimeField(default=timezone.now)

    objects = UserManager()

    USERNAME_FIELD = "email"
    REQUIRED_FIELDS = ["full_name"]

    class Meta:
        ordering = ["-date_joined"]
        indexes = [
            models.Index(fields=["is_staff", "is_active"]),
            models.Index(fields=["is_email_verified"]),
        ]

    def __str__(self):
        return self.email

    @property
    def is_suspended(self):
        return self.suspended_at is not None or not self.is_active

    @property
    def is_platform_admin(self):
        return bool(self.is_active and self.is_staff)

    @property
    def can_bid(self):
        return bool(self.is_active and self.is_email_verified and self.suspended_at is None)

    def get_full_name(self):
        return self.full_name

    def get_short_name(self):
        return self.full_name.split(" ")[0] if self.full_name else self.email
