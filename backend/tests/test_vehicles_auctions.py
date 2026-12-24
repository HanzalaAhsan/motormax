from datetime import timedelta
from decimal import Decimal

import pytest
from django.contrib.auth.models import Permission
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from django.utils import timezone

from apps.audit.models import AuditLog
from apps.auctions.models import Auction
from apps.bidding.models import Bid
from apps.vehicles.models import Vehicle, VehicleImage
from tests.conftest import client_for, make_image_bytes
from tests.helpers import make_auction, make_vehicle, place_bid_via_api

pytestmark = pytest.mark.django_db


def vehicle_payload(**overrides):
    data = {
        "make": "Honda",
        "model": "Civic",
        "variant": "Oriol RS",
        "year": 2022,
        "mileage": 25000,
        "transmission": "cvt",
        "fuel_type": "petrol",
        "engine_capacity": "1500 cc",
        "body_type": "sedan",
        "exterior_color": "White",
        "registration_city": "Karachi",
        "location": "Karachi",
        "description": "Clean car.",
        "condition_notes": "No issues.",
    }
    data.update(overrides)
    return data


def auction_payload(vehicle_id, **overrides):
    now = timezone.now()
    data = {
        "vehicle_id": str(vehicle_id),
        "starting_price": "2500000.00",
        "minimum_increment": "50000.00",
        "reserve_price": "2600000.00",
        "start_at": (now + timedelta(hours=2)).isoformat(),
        "end_at": (now + timedelta(hours=5)).isoformat(),
        "anti_sniping_enabled": True,
        "extension_seconds": 30,
        "maximum_extensions": 3,
        "is_featured": True,
    }
    data.update(overrides)
    return data


def test_admin_vehicle_crud_and_archive(admin_client, api, bidder_client):
    r = admin_client.post("/api/v1/admin/vehicles/", vehicle_payload(), format="json")
    assert r.status_code == 201, r.data
    vehicle_id = r.data["id"]
    assert r.data["title"] == "2022 Honda Civic Oriol RS"
    assert AuditLog.objects.filter(action="VEHICLE_CREATED", entity_id=vehicle_id).exists()

    r = admin_client.patch(f"/api/v1/admin/vehicles/{vehicle_id}/", {"mileage": 26000}, format="json")
    assert r.status_code == 200
    assert r.data["mileage"] == 26000

    r = admin_client.get("/api/v1/admin/vehicles/", {"q": "Civic"})
    assert r.data["count"] == 1

    # Anonymous and non-admin cannot access admin endpoints
    assert api.get("/api/v1/admin/vehicles/").status_code in (401, 403)
    assert bidder_client.get("/api/v1/admin/vehicles/").status_code == 403
    assert bidder_client.post("/api/v1/admin/vehicles/", vehicle_payload(), format="json").status_code == 403

    # Archiving a free vehicle succeeds and hides it from public detail
    r = admin_client.delete(f"/api/v1/admin/vehicles/{vehicle_id}/")
    assert r.status_code == 200
    assert r.data["is_archived"] is True
    assert api.get(f"/api/v1/vehicles/{vehicle_id}/").status_code == 404


def test_staff_without_permissions_is_denied_until_granted(staff_user, db):
    client = client_for(staff_user)
    r = client.post("/api/v1/admin/vehicles/", vehicle_payload(), format="json")
    assert r.status_code == 403
    assert r.data["code"] in ("PERMISSION_DENIED", "ADMIN_REQUIRED")

    perms = Permission.objects.filter(content_type__app_label="vehicles", content_type__model="vehicle")
    staff_user.user_permissions.add(*perms)
    staff_user = type(staff_user).objects.get(pk=staff_user.pk)
    client = client_for(staff_user)
    r = client.post("/api/v1/admin/vehicles/", vehicle_payload(), format="json")
    assert r.status_code == 201


def test_vehicle_validation(admin_client):
    r = admin_client.post("/api/v1/admin/vehicles/", vehicle_payload(year=1900), format="json")
    assert r.status_code == 400
    r = admin_client.post("/api/v1/admin/vehicles/", vehicle_payload(mileage=-5), format="json")
    assert r.status_code == 400
    r = admin_client.post("/api/v1/admin/vehicles/", vehicle_payload(make=""), format="json")
    assert r.status_code == 400


def test_vehicle_image_upload_validation_and_management(admin_client, api):
    vehicle = make_vehicle()
    img1 = make_image_bytes(name="my car photo.jpg")
    img2 = make_image_bytes(fmt="PNG", name="second.png")
    r = admin_client.post(
        f"/api/v1/admin/vehicles/{vehicle.id}/images/", {"images": [img1, img2]}, format="multipart"
    )
    assert r.status_code == 201, r.data
    assert r.data["uploaded"] == 2
    images = r.data["images"]
    assert len(images) == 2
    assert images[0]["is_primary"] is True
    assert images[1]["is_primary"] is False
    stored = list(VehicleImage.objects.filter(vehicle=vehicle))
    assert len(stored) == 2
    for image in stored:
        assert "my car photo" not in image.image.name
        assert f"vehicles/{vehicle.id}/" in image.image.name

    # Only one primary image allowed: setting second as primary flips the first
    second_id = images[1]["id"]
    first_id = images[0]["id"]
    r = admin_client.patch(
        f"/api/v1/admin/vehicles/{vehicle.id}/images/{second_id}/", {"is_primary": True}, format="json"
    )
    assert r.status_code == 200
    assert VehicleImage.objects.get(pk=second_id).is_primary is True
    assert VehicleImage.objects.get(pk=first_id).is_primary is False

    # Reorder
    r = admin_client.post(
        f"/api/v1/admin/vehicles/{vehicle.id}/images/reorder/",
        {"image_ids": [second_id, first_id]},
        format="json",
    )
    assert r.status_code == 200
    assert [i["id"] for i in r.data["images"]] == [second_id, first_id]

    # Delete primary promotes the next image
    r = admin_client.delete(f"/api/v1/admin/vehicles/{vehicle.id}/images/{second_id}/")
    assert r.status_code == 204
    remaining = VehicleImage.objects.get(pk=first_id)
    assert remaining.is_primary is True

    # Invalid file types and fake images
    bad = SimpleUploadedFile("evil.txt", b"not an image", content_type="text/plain")
    r = admin_client.post(f"/api/v1/admin/vehicles/{vehicle.id}/images/", {"images": [bad]}, format="multipart")
    assert r.status_code == 400
    assert r.data["code"] == "INVALID_IMAGE_TYPE"

    fake = SimpleUploadedFile("fake.jpg", b"this is not really a jpeg", content_type="image/jpeg")
    r = admin_client.post(f"/api/v1/admin/vehicles/{vehicle.id}/images/", {"images": [fake]}, format="multipart")
    assert r.status_code == 400
    assert r.data["code"] == "INVALID_IMAGE"

    with override_settings(MAX_IMAGE_UPLOAD_BYTES=100):
        big = make_image_bytes(width=800, height=800, color=(120, 40, 40))
        r = admin_client.post(f"/api/v1/admin/vehicles/{vehicle.id}/images/", {"images": [big]}, format="multipart")
        assert r.status_code == 400
        assert r.data["code"] == "IMAGE_TOO_LARGE"

    public = api.get(f"/api/v1/vehicles/{vehicle.id}/").data
    assert public["primary_image"].startswith("http")
    assert len(public["images"]) == 1


def test_auction_creation_publish_and_editing_rules(admin_client):
    vehicle = make_vehicle()
    r = admin_client.post("/api/v1/admin/auctions/", auction_payload(vehicle.id), format="json")
    assert r.status_code == 201, r.data
    auction_id = r.data["id"]
    assert r.data["status"] == "DRAFT"
    assert r.data["current_price"] == "2500000.00"
    assert AuditLog.objects.filter(action="AUCTION_CREATED", entity_id=auction_id).exists()

    # Validation: end before start
    bad = auction_payload(vehicle.id, end_at=auction_payload(vehicle.id)["start_at"])
    r = admin_client.post("/api/v1/admin/auctions/", bad, format="json")
    assert r.status_code == 400

    # Upcoming: critical settings still editable
    admin_client.post(f"/api/v1/admin/auctions/{auction_id}/publish/")
    r = admin_client.patch(f"/api/v1/admin/auctions/{auction_id}/", {"starting_price": "2600000.00"}, format="json")
    assert r.status_code == 200
    assert r.data["starting_price"] == "2600000.00"
    assert AuditLog.objects.filter(action="AUCTION_UPDATED", entity_id=auction_id).exists()

    # Publish again is rejected
    r = admin_client.post(f"/api/v1/admin/auctions/{auction_id}/publish/")
    assert r.status_code == 409

    # Once live, critical settings are locked
    live = make_auction(vehicle=make_vehicle(), status="LIVE")
    r = admin_client.patch(f"/api/v1/admin/auctions/{live.id}/", {"minimum_increment": "90000.00"}, format="json")
    assert r.status_code == 400
    r = admin_client.patch(f"/api/v1/admin/auctions/{live.id}/", {"title": "Updated title"}, format="json")
    assert r.status_code == 200
    assert r.data["title"] == "Updated title"


def test_archive_vehicle_blocked_when_attached_to_active_auction(admin_client):
    vehicle = make_vehicle()
    make_auction(vehicle=vehicle, status="UPCOMING")
    r = admin_client.delete(f"/api/v1/admin/vehicles/{vehicle.id}/")
    assert r.status_code == 409
    assert r.data["code"] == "VEHICLE_IN_USE"


def test_archived_vehicle_cannot_be_used_in_new_auction(admin_client):
    vehicle = make_vehicle(is_archived=True)
    r = admin_client.post("/api/v1/admin/auctions/", auction_payload(vehicle.id), format="json")
    assert r.status_code == 400


def test_public_auction_listings_filters_and_privacy(bidder, bidder_client, api):
    now = timezone.now()
    toyota = make_vehicle(make="Toyota", model="Corolla", body_type="sedan", year=2021, location="Lahore")
    suzuki = make_vehicle(make="Suzuki", model="Swift", body_type="hatchback", year=2019, location="Karachi",
                          registration_city="Karachi")
    honda = make_vehicle(make="Honda", model="Civic", body_type="sedan", year=2022, location="Lahore",
                         registration_city="Lahore")
    live_sedan = make_auction(toyota, status="LIVE", start_delta=timedelta(hours=-1), end_delta=timedelta(hours=2),
                              starting_price=Decimal("2000000"), reserve_price=Decimal("2100000"),
                              is_featured=True, title="Toyota Corolla Live")
    live_hatch = make_auction(suzuki, status="LIVE", start_delta=timedelta(hours=-1), end_delta=timedelta(minutes=30),
                              starting_price=Decimal("1200000"), title="Suzuki Swift Live")
    upcoming = make_auction(honda, status="UPCOMING", start_delta=timedelta(hours=3), end_delta=timedelta(hours=6),
                            starting_price=Decimal("5000000"), title="Honda Civic Upcoming")
    completed = make_auction(make_vehicle(make="Kia", model="Sportage", body_type="suv"), status="COMPLETED")
    cancelled = make_auction(make_vehicle(make="MG", model="HS"), status="CANCELLED")
    draft = make_auction(make_vehicle(make="BMW", model="3 Series"), status="DRAFT", title="Secret Draft")

    # Live listing sorted by ending soon by default
    r = api.get("/api/v1/auctions/live/")
    assert r.status_code == 200
    assert r.data["count"] == 2
    assert [a["id"] for a in r.data["results"]] == [str(live_hatch.id), str(live_sedan.id)]
    assert r.data["results"][0]["server_time"].endswith("Z")
    assert "reserve_price" not in r.data["results"][0]
    assert r.data["results"][0]["has_reserve"] is False
    assert r.data["results"][1]["has_reserve"] is True

    # Search and filters
    assert api.get("/api/v1/auctions/live/", {"q": "Toyota"}).data["count"] == 1
    assert api.get("/api/v1/auctions/live/", {"make": "Suzuki"}).data["count"] == 1
    assert api.get("/api/v1/auctions/live/", {"body_type": "hatchback"}).data["count"] == 1
    assert api.get("/api/v1/auctions/live/", {"location": "Lahore"}).data["count"] == 1
    assert api.get("/api/v1/auctions/live/", {"year": 2022}).data["count"] == 0
    assert api.get("/api/v1/auctions/live/", {"ordering": "highest_bid"}).data["results"][0]["id"] == str(live_sedan.id)

    # Upcoming, past, featured
    r = api.get("/api/v1/auctions/upcoming/")
    assert [a["id"] for a in r.data["results"]] == [str(upcoming.id)]
    r = api.get("/api/v1/auctions/past/")
    assert {a["id"] for a in r.data["results"]} == {str(completed.id), str(cancelled.id)}
    r = api.get("/api/v1/auctions/past/", {"status": "CANCELLED"})
    assert r.data["count"] == 1
    r = api.get("/api/v1/auctions/featured/")
    assert [a["id"] for a in r.data["results"]] == [str(live_sedan.id)]

    # Draft is not publicly visible
    assert api.get(f"/api/v1/auctions/{draft.id}/").status_code == 404
    assert api.get(f"/api/v1/auctions/{live_sedan.id}/").status_code == 200

    # Filter options endpoint
    options = api.get("/api/v1/auctions/filters/").data
    assert "Toyota" in options["makes"]
    assert any(bt["value"] == "sedan" for bt in options["body_types"])

    # Public bid history never exposes private bidder details
    r = place_bid_via_api(bidder_client, live_sedan.id, "2000000.00", idempotency_key="public-bid-1")
    assert r.status_code == 201, r.data
    bids = api.get(f"/api/v1/auctions/{live_sedan.id}/bids/")
    assert bids.status_code == 200
    assert bids.data["count"] == 1
    item = bids.data["results"][0]
    assert set(item.keys()) == {"id", "amount", "created_at", "display_name"}
    assert item["display_name"].startswith("Bidder***")
    assert "bidder@example.com" not in str(bids.data)
    assert "Bidder One" not in str(bids.data)
    assert Bid.objects.filter(auction=live_sedan).count() == 1

    # Watchlist state is reflected for authenticated bidder
    bidder_client.post("/api/v1/me/watchlist/", {"auction_id": str(live_sedan.id)}, format="json")
    detail = bidder_client.get(f"/api/v1/auctions/{live_sedan.id}/")
    assert detail.data["is_watchlisted"] is True
    assert api.get(f"/api/v1/auctions/{live_sedan.id}/").data["is_watchlisted"] is False


def test_admin_auction_cancel_and_close_require_reason(admin_client):
    auction = make_auction(status="UPCOMING")
    r = admin_client.post(f"/api/v1/admin/auctions/{auction.id}/cancel/", {"reason": ""}, format="json")
    assert r.status_code == 400
    r = admin_client.post(f"/api/v1/admin/auctions/{auction.id}/cancel/", {"reason": "Owner withdrew"}, format="json")
    assert r.status_code == 200
    assert r.data["status"] == "CANCELLED"
    assert r.data["result"]["result_status"] == "CANCELLED"
    # Terminal state cannot be cancelled again
    r = admin_client.post(f"/api/v1/admin/auctions/{auction.id}/cancel/", {"reason": "Again"}, format="json")
    assert r.status_code == 409

    live = make_auction(status="LIVE")
    r = admin_client.post(f"/api/v1/admin/auctions/{live.id}/close/", {}, format="json")
    assert r.status_code == 400
    r = admin_client.post(f"/api/v1/admin/auctions/{live.id}/close/", {"reason": "Manual close by ops"}, format="json")
    assert r.status_code == 200
    assert r.data["status"] == "UNSOLD"
    assert r.data["closed_now"] is True
    r = admin_client.post(f"/api/v1/admin/auctions/{live.id}/close/", {"reason": "Again"}, format="json")
    assert r.status_code == 200
    assert r.data["closed_now"] is False
    assert Auction.objects.get(pk=live.id).result.result_status == "UNSOLD_NO_BIDS"


def test_auction_detail_exposes_full_vehicle_record_with_images(admin_client, api):
    vehicle = make_vehicle(
        description="Two-owner sedan with complete service history.",
        condition_notes="Minor scratch on rear bumper.",
        engine_capacity="1798 cc",
    )
    upload = admin_client.post(
        f"/api/v1/admin/vehicles/{vehicle.id}/images/", {"images": [make_image_bytes()]}, format="multipart"
    )
    assert upload.status_code == 201, upload.data

    auction = make_auction(vehicle=vehicle, status="LIVE", title="Detail serializer check")

    detail = api.get(f"/api/v1/auctions/{auction.id}/")
    assert detail.status_code == 200
    data = detail.data["vehicle"]
    assert data["description"] == "Two-owner sedan with complete service history."
    assert data["condition_notes"] == "Minor scratch on rear bumper."
    assert data["engine_capacity"] == "1798 cc"
    assert len(data["images"]) == 1
    image = data["images"][0]
    assert image["url"].startswith("http")
    assert image["is_primary"] is True
    assert data["primary_image"] == image["url"]

    # Auction list payloads keep the lighter vehicle summary shape.
    listing = api.get("/api/v1/auctions/live/")
    row = next(item for item in listing.data["results"] if item["id"] == str(auction.id))
    assert "images" not in row["vehicle"]
    assert row["vehicle"]["primary_image"] is None or row["vehicle"]["primary_image"].startswith("http")
