import re

import pytest
from django.core import mail
from django.test import override_settings
from freezegun import freeze_time
from rest_framework.test import APIClient
from rest_framework.throttling import ScopedRateThrottle

from apps.accounts.models import User
from apps.bidding.models import Bid
from tests.conftest import client_for, make_image_bytes  # noqa: F401
from tests.helpers import make_auction, place_bid_via_api

pytestmark = pytest.mark.django_db


def extract_token(body, path="verify-email"):
    match = re.search(rf"/{path}\?token=([A-Za-z0-9_\-:%.]+)", body)
    assert match, f"token not found in email body: {body}"
    return match.group(1)


def register_payload(email="newuser@example.com", password="StrongPass123!"):
    return {
        "full_name": "New Bidder",
        "email": email,
        "phone_number": "+923001112223",
        "password": password,
        "confirm_password": password,
        "accept_terms": True,
    }


@override_settings(DEBUG=False, EXPOSE_DEV_TOKENS=False)
def test_register_creates_unverified_account_without_leaking_tokens(api):
    response = api.post("/api/v1/auth/register/", register_payload(), format="json")
    assert response.status_code == 201, response.data
    assert response.data["user"]["email"] == "newuser@example.com"
    assert response.data["user"]["is_email_verified"] is False
    assert "dev_verification_token" not in response.data
    user = User.objects.get(email="newuser@example.com")
    assert user.check_password("StrongPass123!")
    assert user.is_active and not user.is_email_verified


def test_register_validation_errors(api):
    bad = register_payload()
    bad["accept_terms"] = False
    r = api.post("/api/v1/auth/register/", bad, format="json")
    assert r.status_code == 400
    assert "accept_terms" in r.data["errors"]

    mismatch = register_payload(email="x@example.com")
    mismatch["confirm_password"] = "OtherPass123!"
    r = api.post("/api/v1/auth/register/", mismatch, format="json")
    assert r.status_code == 400
    assert "confirm_password" in r.data["errors"]

    weak = register_payload(email="weak@example.com", password="123")
    r = api.post("/api/v1/auth/register/", weak, format="json")
    assert r.status_code == 400
    assert "password" in r.data["errors"]

    r = api.post("/api/v1/auth/register/", register_payload(), format="json")
    assert r.status_code == 201
    r2 = api.post("/api/v1/auth/register/", register_payload(), format="json")
    assert r2.status_code == 400
    assert "email" in r2.data["errors"]


def test_full_registration_email_verification_login_and_profile(db, api, django_capture_on_commit_callbacks):
    with django_capture_on_commit_callbacks(execute=True):
        r = api.post("/api/v1/auth/register/", register_payload(), format="json")
    assert r.status_code == 201
    assert len(mail.outbox) == 1
    assert "Verify your MotorMax Auctions email" in mail.outbox[0].subject
    token = extract_token(mail.outbox[0].body)

    r = api.post("/api/v1/auth/verify-email/", {"token": token}, format="json")
    assert r.status_code == 200
    assert r.data["user"]["is_email_verified"] is True

    # Idempotent verification
    r = api.post("/api/v1/auth/verify-email/", {"token": token}, format="json")
    assert r.status_code == 200

    # Login sets a session and allows /auth/me/
    r = api.post("/api/v1/auth/login/", {"email": "newuser@example.com", "password": "StrongPass123!"}, format="json")
    assert r.status_code == 200, r.data
    assert r.data["user"]["is_email_verified"] is True
    r = api.get("/api/v1/auth/me/")
    assert r.status_code == 200
    assert r.data["email"] == "newuser@example.com"

    # Update profile and notification preferences
    r = api.patch(
        "/api/v1/auth/me/",
        {"full_name": "Updated Name", "notify_outbid": False, "notify_auction_start": False},
        format="json",
    )
    assert r.status_code == 200
    assert r.data["full_name"] == "Updated Name"
    assert r.data["notify_outbid"] is False
    assert r.data["notify_auction_start"] is False

    r = api.post("/api/v1/auth/logout/")
    assert r.status_code == 204
    assert api.get("/api/v1/auth/me/").status_code in (401, 403)


def test_invalid_and_expired_verification_tokens(api, bidder):
    r = api.post("/api/v1/auth/verify-email/", {"token": "not-a-real-token"}, format="json")
    assert r.status_code == 400
    assert r.data["code"] == "INVALID_VERIFICATION_TOKEN"

    from apps.accounts.services.tokens import make_email_verification_token

    with freeze_time("2020-01-01"):
        token = make_email_verification_token(bidder)
    r = api.post("/api/v1/auth/verify-email/", {"token": token}, format="json")
    assert r.status_code == 400
    assert "expired" in r.data["detail"].lower()


def test_login_errors_and_suspended_account(db, api):
    user = User.objects.create_user(
        email="susp@example.com", password="BidderPass123!", full_name="Susp Ended", is_email_verified=True
    )
    r = api.post("/api/v1/auth/login/", {"email": "susp@example.com", "password": "wrong"}, format="json")
    assert r.status_code == 401
    assert r.data["code"] == "INVALID_CREDENTIALS"

    user.is_active = False
    user.save()
    r = api.post("/api/v1/auth/login/", {"email": "susp@example.com", "password": "BidderPass123!"}, format="json")
    assert r.status_code == 403
    assert r.data["code"] == "ACCOUNT_SUSPENDED"


def test_resend_verification_and_password_reset(db, api, django_capture_on_commit_callbacks):
    user = User.objects.create_user(
        email="forgetful@example.com", password="OldPass12345!", full_name="Forgetful User", is_email_verified=False
    )
    with django_capture_on_commit_callbacks(execute=True):
        r = api.post("/api/v1/auth/resend-verification/", {"email": "forgetful@example.com"}, format="json")
    assert r.status_code == 200
    assert len(mail.outbox) == 1
    token = extract_token(mail.outbox[0].body)
    assert api.post("/api/v1/auth/verify-email/", {"token": token}, format="json").status_code == 200

    # Unknown email returns the same generic response and sends no mail
    mail.outbox.clear()
    with django_capture_on_commit_callbacks(execute=True):
        r = api.post("/api/v1/auth/forgot-password/", {"email": "nobody@example.com"}, format="json")
    assert r.status_code == 200
    assert len(mail.outbox) == 0

    with django_capture_on_commit_callbacks(execute=True):
        r = api.post("/api/v1/auth/forgot-password/", {"email": "forgetful@example.com"}, format="json")
    assert r.status_code == 200
    assert len(mail.outbox) == 1
    reset_token = extract_token(mail.outbox[0].body, "reset-password")
    r = api.post(
        "/api/v1/auth/reset-password/",
        {"token": reset_token, "password": "BrandNewPass456!", "confirm_password": "BrandNewPass456!"},
        format="json",
    )
    assert r.status_code == 200
    user.refresh_from_db()
    assert user.check_password("BrandNewPass456!")
    # Token cannot be reused after the password changed
    r = api.post(
        "/api/v1/auth/reset-password/",
        {"token": reset_token, "password": "AnotherPass789!", "confirm_password": "AnotherPass789!"},
        format="json",
    )
    assert r.status_code == 400


def test_session_requests_require_csrf_token(bidder, bidder_client):
    auction = make_auction(status="LIVE")
    strict = APIClient(enforce_csrf_checks=True)
    strict.force_login(bidder)
    r = strict.post(f"/api/v1/auctions/{auction.id}/bids/", {"amount": "1000000.00"}, format="json")
    assert r.status_code == 403
    assert Bid.objects.count() == 0

    # Fetch the CSRF cookie via the API helper and retry with the header
    r = strict.get("/api/v1/auth/csrf/")
    assert r.status_code == 200
    csrf_token = r.data["csrfToken"] or strict.cookies["csrftoken"].value
    r = strict.post(
        f"/api/v1/auctions/{auction.id}/bids/",
        {"amount": "1000000.00"},
        format="json",
        HTTP_X_CSRFTOKEN=csrf_token,
    )
    assert r.status_code == 201, r.data
    assert Bid.objects.count() == 1


def test_login_endpoint_is_rate_limited(api, db, monkeypatch):
    monkeypatch.setattr(ScopedRateThrottle, "THROTTLE_RATES", {"auth_login": "3/min"})
    from django.core.cache import cache

    cache.clear()
    payload = {"email": "nobody@example.com", "password": "whatever123"}
    statuses = [api.post("/api/v1/auth/login/", payload, format="json").status_code for _ in range(4)]
    assert statuses[:3] == [401, 401, 401]
    assert statuses[3] == 429
    response = api.post("/api/v1/auth/login/", payload, format="json")
    assert response.data["code"] == "THROTTLED"


def test_unverified_user_can_login_but_cannot_bid(db, api, unverified_user):
    r = api.post("/api/v1/auth/login/", {"email": "unverified@example.com", "password": "BidderPass123!"}, format="json")
    assert r.status_code == 200
    auction = make_auction(status="LIVE")
    r = place_bid_via_api(api, auction.id, "1000000.00")
    assert r.status_code == 403
    assert r.data["code"] == "EMAIL_NOT_VERIFIED"
    assert Bid.objects.count() == 0


def test_csrf_cookie_endpoint(api):
    r = api.get("/api/v1/auth/csrf/")
    assert r.status_code == 200
    assert r.data["csrfToken"]
    assert "csrftoken" in r.cookies


def test_login_returns_token_and_token_auth_works_without_session(db, api, bidder):
    r = api.post("/api/v1/auth/login/", {"email": "bidder@example.com", "password": "BidderPass123!"}, format="json")
    assert r.status_code == 200
    token = r.data["token"]
    assert token

    # Fresh client with no cookies (simulates mobile browsers blocking cross-site cookies).
    from rest_framework.test import APIClient

    token_client = APIClient()
    token_client.credentials(HTTP_AUTHORIZATION=f"Token {token}")
    me = token_client.get("/api/v1/auth/me/")
    assert me.status_code == 200
    assert me.data["email"] == "bidder@example.com"

    # Token-authenticated unsafe request does not require a CSRF token even on a strict client.
    strict = APIClient(enforce_csrf_checks=True)
    strict.credentials(HTTP_AUTHORIZATION=f"Token {token}")
    auction = make_auction(status="LIVE")
    bid = strict.post(f"/api/v1/auctions/{auction.id}/bids/", {"amount": "1000000.00"}, format="json")
    assert bid.status_code == 201, bid.data

    # Stale/revoked token is rejected on /auth/me
    token_client.credentials(HTTP_AUTHORIZATION="Token not-a-real-token")
    assert token_client.get("/api/v1/auth/me/").status_code == 401


def test_logout_revokes_token(db, api, bidder):
    from rest_framework.test import APIClient

    r = api.post("/api/v1/auth/login/", {"email": "bidder@example.com", "password": "BidderPass123!"}, format="json")
    token = r.data["token"]
    token_client = APIClient()
    token_client.credentials(HTTP_AUTHORIZATION=f"Token {token}")
    assert token_client.get("/api/v1/auth/me/").status_code == 200

    logout = token_client.post("/api/v1/auth/logout/")
    assert logout.status_code == 204
    # The token no longer authenticates after logout
    assert token_client.get("/api/v1/auth/me/").status_code == 401


def test_registration_succeeds_even_when_email_delivery_fails(db, api, django_capture_on_commit_callbacks, monkeypatch):
    from apps.notifications.tasks import send_transactional_email_task

    def failing_delay(*args, **kwargs):
        raise RuntimeError("SMTP server unavailable")

    monkeypatch.setattr(send_transactional_email_task, "delay", failing_delay)
    with django_capture_on_commit_callbacks(execute=True):
        r = api.post("/api/v1/auth/register/", register_payload(email="smtpdown@example.com"), format="json")
    assert r.status_code == 201, r.data
    assert User.objects.filter(email="smtpdown@example.com").exists()
    assert mail.outbox == []


def test_password_reset_request_succeeds_when_email_delivery_fails(db, api, django_capture_on_commit_callbacks, monkeypatch):
    User.objects.create_user(
        email="resetdown@example.com", password="BidderPass123!", full_name="Reset Down", is_email_verified=True
    )
    from apps.notifications.tasks import send_transactional_email_task

    def failing_delay(*args, **kwargs):
        raise RuntimeError("SMTP server unavailable")

    monkeypatch.setattr(send_transactional_email_task, "delay", failing_delay)
    with django_capture_on_commit_callbacks(execute=True):
        r = api.post("/api/v1/auth/forgot-password/", {"email": "resetdown@example.com"}, format="json")
    assert r.status_code == 200, r.data
    assert "message" in r.data
