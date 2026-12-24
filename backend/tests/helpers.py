from datetime import timedelta
from decimal import Decimal

from django.utils import timezone

from apps.auctions.models import Auction
from apps.vehicles.models import Vehicle


def make_vehicle(**overrides):
    data = dict(
        make="Toyota",
        model="Corolla",
        variant="Altis Grande",
        year=2021,
        mileage=40000,
        transmission="automatic",
        fuel_type="petrol",
        engine_capacity="1800 cc",
        body_type="sedan",
        exterior_color="Black",
        registration_city="Lahore",
        location="Lahore",
    )
    data.update(overrides)
    return Vehicle.objects.create(**data)


def make_auction(vehicle=None, *, status=None, now=None, start_delta=None, end_delta=None, **overrides):
    if vehicle is None:
        vehicle = make_vehicle()
    now = now or timezone.now()
    status = status or Auction.Status.LIVE
    if status in (Auction.Status.DRAFT, Auction.Status.UPCOMING):
        default_start, default_end = timedelta(hours=1), timedelta(hours=3)
    elif status == Auction.Status.LIVE:
        default_start, default_end = timedelta(hours=-1), timedelta(hours=1)
    else:
        default_start, default_end = timedelta(hours=-3), timedelta(hours=-2)
    start_at = now + (start_delta if start_delta is not None else default_start)
    end_at = now + (end_delta if end_delta is not None else default_end)
    data = dict(
        vehicle=vehicle,
        title=vehicle.display_title,
        status=status,
        currency="PKR",
        starting_price=Decimal("1000000.00"),
        current_price=Decimal("1000000.00"),
        minimum_increment=Decimal("50000.00"),
        reserve_price=None,
        start_at=start_at,
        end_at=end_at,
        effective_end_at=end_at,
        anti_sniping_enabled=True,
        extension_seconds=30,
        maximum_extensions=2,
        published_at=None if status == Auction.Status.DRAFT else now - timedelta(hours=1),
        closed_at=now if status in Auction.ENDED_STATUSES else None,
    )
    data.update(overrides)
    if "effective_end_at" not in overrides:
        data["effective_end_at"] = data["end_at"]
    if "current_price" not in overrides:
        data["current_price"] = data["starting_price"]
    return Auction.objects.create(**data)


def place_bid_via_api(client, auction_id, amount, idempotency_key=None, extra_headers=None):
    payload = {"amount": str(amount)}
    if idempotency_key:
        payload["idempotency_key"] = idempotency_key
    headers = extra_headers or {}
    return client.post(
        f"/api/v1/auctions/{auction_id}/bids/", payload, format="json", **({"HTTP_IDEMPOTENCY_KEY": headers["Idempotency-Key"]} if "Idempotency-Key" in headers else {})
    )
