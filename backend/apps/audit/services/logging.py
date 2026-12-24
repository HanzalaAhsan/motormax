"""Append-only audit logging service."""
from datetime import date, datetime
from decimal import Decimal
import uuid

from apps.audit.models import AuditLog


def sanitize(value):
    """Convert values to JSON-safe primitives and strip anything sensitive."""
    if value is None or isinstance(value, (bool, int, float, str)):
        return value
    if isinstance(value, Decimal):
        return format(value, "f")
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    if isinstance(value, uuid.UUID):
        return str(value)
    if isinstance(value, dict):
        blocked = {"password", "token", "secret", "authorization", "cookie", "session"}
        return {
            str(k): sanitize(v)
            for k, v in value.items()
            if not any(b in str(k).lower() for b in blocked)
        }
    if isinstance(value, (list, tuple, set)):
        return [sanitize(v) for v in value]
    return str(value)


def log_action(*, actor, action, entity_type, entity_id="", reason="", before=None, after=None):
    return AuditLog.objects.create(
        actor=actor if getattr(actor, "pk", None) else None,
        action=action,
        entity_type=entity_type,
        entity_id=str(entity_id) if entity_id is not None else "",
        reason=reason or "",
        before_data=sanitize(before or {}),
        after_data=sanitize(after or {}),
    )
