import io
import json
from urllib.error import HTTPError

import pytest
from django.core import mail
from django.core.exceptions import ImproperlyConfigured
from django.test import override_settings

from common import email_backends


class FakeResponse:
    def __init__(self, body=b'{"messageId": "test"}'):
        self._body = body

    def read(self):
        return self._body

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False


def test_brevo_backend_posts_expected_payload(monkeypatch):
    captured = {}

    def fake_urlopen(request, timeout=None):
        captured["url"] = request.full_url
        captured["headers"] = {k.lower(): v for k, v in request.header_items()}
        captured["payload"] = json.loads(request.data.decode("utf-8"))
        captured["timeout"] = timeout
        return FakeResponse()

    monkeypatch.setattr(email_backends, "urlopen", fake_urlopen)
    with override_settings(
        EMAIL_BACKEND="common.email_backends.BrevoEmailBackend",
        BREVO_API_KEY="xkeysib-test-key",
        DEFAULT_FROM_EMAIL="MotorMax Auctions <hanzalaahsan1000@gmail.com>",
        EMAIL_TIMEOUT=7,
    ):
        sent = mail.send_mail(
            "Verify your MotorMax Auctions email",
            "Click https://example.test/verify?token=abc",
            "MotorMax Auctions <hanzalaahsan1000@gmail.com>",
            ["bidder@example.com"],
        )

    assert sent == 1
    assert captured["url"] == "https://api.brevo.com/v3/smtp/email"
    assert captured["headers"]["api-key"] == "xkeysib-test-key"
    assert captured["timeout"] == 7
    payload = captured["payload"]
    assert payload["sender"] == {"email": "hanzalaahsan1000@gmail.com", "name": "MotorMax Auctions"}
    assert payload["to"] == [{"email": "bidder@example.com"}]
    assert payload["subject"] == "Verify your MotorMax Auctions email"
    assert "verify?token=abc" in payload["textContent"]


def test_resend_backend_posts_expected_payload(monkeypatch):
    captured = {}

    def fake_urlopen(request, timeout=None):
        captured["url"] = request.full_url
        captured["headers"] = {k.lower(): v for k, v in request.header_items()}
        captured["payload"] = json.loads(request.data.decode("utf-8"))
        return FakeResponse()

    monkeypatch.setattr(email_backends, "urlopen", fake_urlopen)
    with override_settings(
        EMAIL_BACKEND="common.email_backends.ResendEmailBackend",
        RESEND_API_KEY="re_test_key",
        DEFAULT_FROM_EMAIL="MotorMax Auctions <onboarding@resend.dev>",
    ):
        sent = mail.send_mail("Reset password", "Reset body", None, ["bidder@example.com"])

    assert sent == 1
    assert captured["url"] == "https://api.resend.com/emails"
    assert captured["headers"]["authorization"] == "Bearer re_test_key"
    payload = captured["payload"]
    assert payload["from"] == "MotorMax Auctions <onboarding@resend.dev>"
    assert payload["to"] == ["bidder@example.com"]
    assert payload["subject"] == "Reset password"
    assert payload["text"] == "Reset body"


def test_http_backend_raises_clear_error_on_api_rejection(monkeypatch):
    def failing_urlopen(request, timeout=None):
        raise HTTPError(request.full_url, 401, "Unauthorized", {}, io.BytesIO(b'{"message":"bad key"}'))

    monkeypatch.setattr(email_backends, "urlopen", failing_urlopen)
    with override_settings(EMAIL_BACKEND="common.email_backends.BrevoEmailBackend", BREVO_API_KEY="bad"):
        with pytest.raises(RuntimeError) as exc_info:
            mail.send_mail("Subject", "Body", "a@example.com", ["b@example.com"])
    assert "HTTP 401" in str(exc_info.value)
    assert "bad key" in str(exc_info.value)


def test_http_backend_requires_api_key():
    with override_settings(EMAIL_BACKEND="common.email_backends.BrevoEmailBackend", BREVO_API_KEY=""):
        with pytest.raises(ImproperlyConfigured):
            mail.send_mail("Subject", "Body", "a@example.com", ["b@example.com"])
