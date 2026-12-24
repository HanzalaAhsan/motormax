import hashlib
from datetime import datetime, timezone as dt_timezone
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP

MONEY_QUANT = Decimal("0.01")


class MoneyError(ValueError):
    pass


def parse_money(value):
    """Parse an incoming monetary value into a quantized Decimal (2 dp).

    Never uses binary floating point for arithmetic. Strings are preferred.
    """
    if value is None or isinstance(value, bool):
        raise MoneyError("A valid monetary amount is required.")
    if isinstance(value, float):
        value = repr(value)
    try:
        amount = Decimal(str(value).strip())
    except (InvalidOperation, ValueError):
        raise MoneyError("A valid monetary amount is required.")
    if not amount.is_finite():
        raise MoneyError("A valid monetary amount is required.")
    quantized = amount.quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)
    if quantized != amount:
        raise MoneyError("Amounts may have at most two decimal places.")
    if abs(quantized) >= Decimal("1000000000000"):
        raise MoneyError("Amount is too large.")
    return quantized


def normalize_decimal(value):
    if value is None:
        return None
    return format(Decimal(value).quantize(MONEY_QUANT), "f")


def iso_z(dt):
    if dt is None:
        return None
    if isinstance(dt, datetime):
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=dt_timezone.utc)
        return dt.astimezone(dt_timezone.utc).isoformat().replace("+00:00", "Z")
    return dt


def bidder_display_name(user_id):
    """Privacy-preserving public label, deterministic for a user id."""
    digest = hashlib.sha256(f"bidder:{user_id}".encode()).hexdigest()
    return f"Bidder***{int(digest[:6], 16) % 10000:04d}"


def decimal_to_str(value):
    if value is None:
        return None
    return format(Decimal(value), "f")
