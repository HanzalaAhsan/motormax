import os
import uuid

from django.conf import settings
from django.db import models

from common.models import TimeStampedModel, UUIDModel


def vehicle_image_upload_path(instance, filename):
    """Never trust the original filename: always store under a random UUID name."""
    ext = os.path.splitext(filename)[1].lower()
    if ext not in (".jpg", ".jpeg", ".png", ".webp"):
        ext = ".jpg"
    return f"vehicles/{instance.vehicle_id}/{uuid.uuid4().hex}{ext}"


class Vehicle(UUIDModel, TimeStampedModel):
    class Transmission(models.TextChoices):
        AUTOMATIC = "automatic", "Automatic"
        MANUAL = "manual", "Manual"
        CVT = "cvt", "CVT"
        DCT = "dct", "Dual-clutch (DCT)"
        OTHER = "other", "Other"

    class FuelType(models.TextChoices):
        PETROL = "petrol", "Petrol"
        DIESEL = "diesel", "Diesel"
        HYBRID = "hybrid", "Hybrid"
        ELECTRIC = "electric", "Electric"
        CNG = "cng", "CNG"
        LPG = "lpg", "LPG"
        OTHER = "other", "Other"

    class BodyType(models.TextChoices):
        SEDAN = "sedan", "Sedan"
        SUV = "suv", "SUV"
        HATCHBACK = "hatchback", "Hatchback"
        CROSSOVER = "crossover", "Crossover"
        COUPE = "coupe", "Coupe"
        PICKUP = "pickup", "Pickup"
        VAN = "van", "Van"
        OTHER = "other", "Other"

    make = models.CharField(max_length=80, db_index=True)
    model = models.CharField(max_length=80, db_index=True)
    variant = models.CharField(max_length=120, blank=True, default="")
    year = models.PositiveSmallIntegerField(db_index=True)
    mileage = models.PositiveIntegerField(default=0)
    transmission = models.CharField(max_length=20, choices=Transmission.choices, default=Transmission.AUTOMATIC)
    fuel_type = models.CharField(max_length=20, choices=FuelType.choices, default=FuelType.PETROL)
    engine_capacity = models.CharField(max_length=40, blank=True, default="")
    body_type = models.CharField(max_length=20, choices=BodyType.choices, default=BodyType.SEDAN, db_index=True)
    exterior_color = models.CharField(max_length=60, blank=True, default="")
    registration_city = models.CharField(max_length=80, blank=True, default="")
    location = models.CharField(max_length=120, blank=True, default="")
    description = models.TextField(blank=True, default="")
    condition_notes = models.TextField(blank=True, default="")
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="vehicles_created"
    )
    is_archived = models.BooleanField(default=False, db_index=True)
    archived_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["is_archived", "make", "model"], name="vehicle_arch_make_model_idx"),
        ]

    def __str__(self):
        return self.display_title

    @property
    def display_title(self):
        parts = [str(self.year), self.make, self.model]
        if self.variant:
            parts.append(self.variant)
        return " ".join(p for p in parts if p).strip()

    @property
    def primary_image(self):
        images = list(self.images.all())
        for image in images:
            if image.is_primary:
                return image
        return images[0] if images else None


class VehicleImage(UUIDModel):
    vehicle = models.ForeignKey(Vehicle, on_delete=models.CASCADE, related_name="images")
    image = models.ImageField(upload_to=vehicle_image_upload_path, max_length=500)
    alt_text = models.CharField(max_length=200, blank=True, default="")
    is_primary = models.BooleanField(default=False)
    sort_order = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["sort_order", "created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["vehicle"],
                condition=models.Q(is_primary=True),
                name="one_primary_image_per_vehicle",
            ),
        ]
        indexes = [models.Index(fields=["vehicle", "sort_order"], name="vehicle_img_order_idx")]

    def __str__(self):
        return f"Image {self.id} for {self.vehicle_id}"
