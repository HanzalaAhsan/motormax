import io

import pytest
from django.contrib.auth import get_user_model
from django.core.cache import cache
from PIL import Image
from rest_framework.test import APIClient

User = get_user_model()


@pytest.fixture(autouse=True)
def _clear_cache():
    cache.clear()
    yield
    cache.clear()


@pytest.fixture
def api():
    return APIClient()


@pytest.fixture
def admin_user(db):
    return User.objects.create_superuser(
        email="admin@example.com", password="AdminPass123!", full_name="Admin User", is_email_verified=True
    )


@pytest.fixture
def staff_user(db):
    return User.objects.create_user(
        email="staff@example.com", password="StaffPass123!", full_name="Staff User",
        is_email_verified=True, is_staff=True,
    )


@pytest.fixture
def bidder(db):
    return User.objects.create_user(
        email="bidder@example.com", password="BidderPass123!", full_name="Bidder One",
        phone_number="+920000000001", is_email_verified=True,
    )


@pytest.fixture
def bidder2(db):
    return User.objects.create_user(
        email="bidder2@example.com", password="BidderPass123!", full_name="Bidder Two",
        phone_number="+920000000002", is_email_verified=True,
    )


@pytest.fixture
def bidder3(db):
    return User.objects.create_user(
        email="bidder3@example.com", password="BidderPass123!", full_name="Bidder Three",
        is_email_verified=True,
    )


@pytest.fixture
def unverified_user(db):
    return User.objects.create_user(
        email="unverified@example.com", password="BidderPass123!", full_name="Unverified User",
        is_email_verified=False,
    )


def client_for(user):
    client = APIClient()
    client.force_login(user)
    return client


@pytest.fixture
def bidder_client(bidder):
    return client_for(bidder)


@pytest.fixture
def bidder2_client(bidder2):
    return client_for(bidder2)


@pytest.fixture
def admin_client(admin_user):
    return client_for(admin_user)


def make_image_bytes(width=400, height=300, fmt="JPEG", color=(20, 80, 60), name="car.jpg"):
    img = Image.new("RGB", (width, height), color)
    buf = io.BytesIO()
    img.save(buf, format=fmt)
    from django.core.files.uploadedfile import SimpleUploadedFile

    content_type = {"JPEG": "image/jpeg", "PNG": "image/png", "WEBP": "image/webp"}[fmt]
    return SimpleUploadedFile(name, buf.getvalue(), content_type=content_type)
