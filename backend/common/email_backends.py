"""HTTP-API email backends for hosts where outbound SMTP is blocked (e.g. Render free).

Both backends send over HTTPS (port 443), so no SMTP ports are needed.
Configure via environment variables:

    EMAIL_BACKEND=common.email_backends.BrevoEmailBackend
    BREVO_API_KEY=xkeysib-...

or

    EMAIL_BACKEND=common.email_backends.ResendEmailBackend
    RESEND_API_KEY=re_...
"""
import json
import os
from email.utils import parseaddr
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from django.conf import settings
from django.core.exceptions import ImproperlyConfigured
from django.core.mail.backends.base import BaseEmailBackend


def _setting(name):
    value = getattr(settings, name, None)
    return value if value else os.environ.get(name, "")


def _post_json(url, payload, headers, timeout):
    body = json.dumps(payload).encode("utf-8")
    request = Request(url, data=body, headers=headers, method="POST")
    try:
        with urlopen(request, timeout=timeout) as response:
            return response.read()
    except HTTPError as exc:
        detail = ""
        try:
            detail = exc.read().decode("utf-8", errors="replace")[:500]
        except Exception:  # pragma: no cover - defensive
            pass
        raise RuntimeError(f"Email API rejected the message (HTTP {exc.code}): {detail}") from exc
    except URLError as exc:
        raise RuntimeError(f"Email API request failed: {exc.reason}") from exc


class BrevoEmailBackend(BaseEmailBackend):
    """Sends email through Brevo's transactional API (https://api.brevo.com/v3/smtp/email)."""

    api_url = "https://api.brevo.com/v3/smtp/email"

    def send_messages(self, email_messages):
        api_key = _setting("BREVO_API_KEY")
        if not api_key:
            raise ImproperlyConfigured("BREVO_API_KEY is not configured for BrevoEmailBackend.")
        timeout = getattr(settings, "EMAIL_TIMEOUT", 10) or 10
        sent = 0
        for message in email_messages:
            from_name, from_email = parseaddr(message.from_email or settings.DEFAULT_FROM_EMAIL)
            payload = {
                "sender": {"email": from_email, **({"name": from_name} if from_name else {})},
                "to": [{"email": address} for address in message.to],
                "subject": message.subject,
                "textContent": message.body,
            }
            if message.cc:
                payload["cc"] = [{"email": address} for address in message.cc]
            if message.bcc:
                payload["bcc"] = [{"email": address} for address in message.bcc]
            _post_json(
                self.api_url,
                payload,
                {
                    "api-key": api_key,
                    "Content-Type": "application/json",
                    "Accept": "application/json",
                },
                timeout,
            )
            sent += 1
        return sent


class ResendEmailBackend(BaseEmailBackend):
    """Sends email through Resend's API (https://api.resend.com/emails)."""

    api_url = "https://api.resend.com/emails"

    def send_messages(self, email_messages):
        api_key = _setting("RESEND_API_KEY")
        if not api_key:
            raise ImproperlyConfigured("RESEND_API_KEY is not configured for ResendEmailBackend.")
        timeout = getattr(settings, "EMAIL_TIMEOUT", 10) or 10
        sent = 0
        for message in email_messages:
            payload = {
                "from": message.from_email or settings.DEFAULT_FROM_EMAIL,
                "to": list(message.to),
                "subject": message.subject,
                "text": message.body,
            }
            if message.cc:
                payload["cc"] = list(message.cc)
            if message.bcc:
                payload["bcc"] = list(message.bcc)
            _post_json(
                self.api_url,
                payload,
                {
                    "Authorization": f"Bearer {api_key}",
                    "Content-Type": "application/json",
                    "Accept": "application/json",
                },
                timeout,
            )
            sent += 1
        return sent
