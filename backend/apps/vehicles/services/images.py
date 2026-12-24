"""Safe vehicle image handling and vehicle lifecycle services."""
import io
import os
import uuid

from django.conf import settings
from django.core.files.base import ContentFile
from django.db import transaction
from django.utils import timezone
from PIL import Image, UnidentifiedImageError

from apps.audit.services.logging import log_action
from apps.vehicles.models import Vehicle, VehicleImage
from common.exceptions import DomainError

FORMAT_EXTENSIONS = {"JPEG": ".jpg", "PNG": ".png", "WEBP": ".webp"}
MAX_DIMENSION = 9000


def validate_image_upload(uploaded_file):
    """Validate type, size and actual image contents. Returns the safe extension."""
    if uploaded_file is None:
        raise DomainError("No image file was provided.", code="IMAGE_REQUIRED", status_code=400)
    size = getattr(uploaded_file, "size", None)
    if size is None or size <= 0:
        raise DomainError("The uploaded image file is empty.", code="INVALID_IMAGE", status_code=400)
    if size > settings.MAX_IMAGE_UPLOAD_BYTES:
        limit_mb = settings.MAX_IMAGE_UPLOAD_BYTES // (1024 * 1024)
        raise DomainError(
            f"Images must be {limit_mb} MB or smaller.", code="IMAGE_TOO_LARGE", status_code=400
        )
    content_type = (getattr(uploaded_file, "content_type", "") or "").lower()
    extension = os.path.splitext(getattr(uploaded_file, "name", "") or "")[1].lower()
    if content_type not in settings.ALLOWED_IMAGE_CONTENT_TYPES or extension not in (
        ".jpg",
        ".jpeg",
        ".png",
        ".webp",
    ):
        raise DomainError(
            "Only JPEG, PNG and WebP images are supported.", code="INVALID_IMAGE_TYPE", status_code=400
        )
    try:
        uploaded_file.seek(0)
        data = uploaded_file.read()
        uploaded_file.seek(0)
        buffer = io.BytesIO(data)
        image = Image.open(buffer)
        image.verify()
        buffer = io.BytesIO(data)
        image = Image.open(buffer)
        fmt = image.format
        width, height = image.size
        image.close()
    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError):
        raise DomainError("The uploaded file is not a valid image.", code="INVALID_IMAGE", status_code=400)
    if fmt not in FORMAT_EXTENSIONS:
        raise DomainError(
            "Only JPEG, PNG and WebP images are supported.", code="INVALID_IMAGE_TYPE", status_code=400
        )
    if width < 50 or height < 50 or width > MAX_DIMENSION or height > MAX_DIMENSION:
        raise DomainError("Image dimensions are outside the allowed range.", code="INVALID_IMAGE_DIMENSIONS", status_code=400)
    return FORMAT_EXTENSIONS[fmt]


@transaction.atomic
def add_vehicle_image(vehicle, uploaded_file, alt_text="", is_primary=False):
    if vehicle.is_archived:
        raise DomainError("Cannot add images to an archived vehicle.", code="VEHICLE_ARCHIVED", status_code=409)
    ext = validate_image_upload(uploaded_file)
    uploaded_file.seek(0)
    content = uploaded_file.read()
    existing_count = VehicleImage.objects.filter(vehicle=vehicle).count()
    make_primary = bool(is_primary) or existing_count == 0
    if make_primary:
        VehicleImage.objects.filter(vehicle=vehicle, is_primary=True).update(is_primary=False)
    image = VehicleImage(
        vehicle=vehicle,
        alt_text=(alt_text or vehicle.display_title)[:200],
        is_primary=make_primary,
        sort_order=existing_count,
    )
    image.image.save(f"{uuid.uuid4().hex}{ext}", ContentFile(content), save=False)
    image.save()
    return image


@transaction.atomic
def set_primary_image(vehicle, image_id):
    image = VehicleImage.objects.select_for_update().filter(vehicle=vehicle, pk=image_id).first()
    if image is None:
        raise DomainError("Image not found.", code="IMAGE_NOT_FOUND", status_code=404)
    VehicleImage.objects.filter(vehicle=vehicle, is_primary=True).exclude(pk=image.pk).update(is_primary=False)
    if not image.is_primary:
        image.is_primary = True
        image.save(update_fields=["is_primary"])
    return image


@transaction.atomic
def reorder_images(vehicle, ordered_ids):
    images = {str(img.id): img for img in VehicleImage.objects.filter(vehicle=vehicle)}
    if set(str(i) for i in ordered_ids) != set(images.keys()):
        raise DomainError(
            "The reorder list must contain every image of this vehicle exactly once.",
            code="INVALID_IMAGE_ORDER",
            status_code=400,
        )
    for index, image_id in enumerate(ordered_ids):
        image = images[str(image_id)]
        image.sort_order = index
        image.save(update_fields=["sort_order"])
    return list(VehicleImage.objects.filter(vehicle=vehicle))


@transaction.atomic
def delete_vehicle_image(vehicle, image_id):
    image = VehicleImage.objects.select_for_update().filter(vehicle=vehicle, pk=image_id).first()
    if image is None:
        raise DomainError("Image not found.", code="IMAGE_NOT_FOUND", status_code=404)
    was_primary = image.is_primary
    storage, name = image.image.storage, image.image.name
    image.delete()
    if was_primary:
        next_image = VehicleImage.objects.filter(vehicle=vehicle).order_by("sort_order", "created_at").first()
        if next_image:
            next_image.is_primary = True
            next_image.save(update_fields=["is_primary"])
    if name:
        try:
            storage.delete(name)
        except Exception:  # pragma: no cover - best effort cleanup
            pass
    return True


ACTIVE_AUCTION_STATUSES = ("DRAFT", "UPCOMING", "LIVE")


def archive_vehicle(vehicle, actor=None):
    if vehicle.is_archived:
        return vehicle
    active = vehicle.auctions.filter(status__in=ACTIVE_AUCTION_STATUSES).exists()
    if active:
        raise DomainError(
            "This vehicle is attached to an active or draft auction and cannot be archived.",
            code="VEHICLE_IN_USE",
            status_code=409,
        )
    before = {"is_archived": False}
    vehicle.is_archived = True
    vehicle.archived_at = timezone.now()
    vehicle.save(update_fields=["is_archived", "archived_at", "updated_at"])
    log_action(
        actor=actor,
        action="VEHICLE_ARCHIVED",
        entity_type="Vehicle",
        entity_id=vehicle.id,
        after={"is_archived": True},
        before=before,
    )
    return vehicle
