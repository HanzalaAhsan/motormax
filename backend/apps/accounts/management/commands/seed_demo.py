"""Seed realistic demo data for local development and manual QA.

Creates an administrator, verified bidders, vehicles with original generated
placeholder artwork, and auctions in every lifecycle state. All bid data is
written with the same invariants the bid engine maintains.
"""
import io
import os
from datetime import timedelta
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management.base import BaseCommand
from django.db import transaction
from django.utils import timezone
from PIL import Image, ImageDraw, ImageFont

from apps.accounts.models import User
from apps.auctions.models import Auction, AuctionParticipant, AuctionResult
from apps.auctions.services.lifecycle import cancel_auction, process_due_auctions, publish_auction
from apps.bidding.models import Bid
from apps.bidding.services.close_auction import finalize_auction_locked
from apps.notifications.models import Notification
from apps.vehicles.models import Vehicle, VehicleImage
from apps.vehicles.services.images import add_vehicle_image
from apps.watchlist.models import WatchlistItem
from common.utilities import bidder_display_name

BODY_COLORS = {
    "sedan": ((18, 34, 30), (16, 185, 129)),
    "suv": ((20, 26, 38), (56, 189, 248)),
    "hatchback": ((32, 24, 20), (249, 115, 22)),
    "pickup": ((26, 28, 24), (163, 230, 53)),
    "crossover": ((28, 22, 36), (168, 85, 247)),
}


def make_placeholder_image(title, subtitle, body_type="sedan"):
    width, height = 1280, 800
    bg, accent = BODY_COLORS.get(body_type, BODY_COLORS["sedan"])
    img = Image.new("RGB", (width, height), bg)
    draw = ImageDraw.Draw(img)
    for y in range(height):
        ratio = y / height
        r = int(bg[0] * (1 - ratio * 0.55) + 4)
        g = int(bg[1] * (1 - ratio * 0.55) + 6)
        b = int(bg[2] * (1 - ratio * 0.55) + 5)
        draw.line([(0, y), (width, y)], fill=(r, g, b))
    for i in range(0, width, 64):
        draw.line([(i, 0), (i, height)], fill=(min(255, bg[0] + 8), min(255, bg[1] + 10), min(255, bg[2] + 10)), width=1)
    draw.ellipse([(width * 0.12, height * 0.58), (width * 0.88, height * 0.86)], fill=(8, 12, 11))
    body_y0, body_y1 = int(height * 0.5), int(height * 0.74)
    if body_type in ("suv", "crossover", "pickup"):
        draw.rounded_rectangle([width * 0.2, height * 0.38, width * 0.8, body_y1], radius=42, fill=(228, 234, 230))
        draw.rounded_rectangle([width * 0.3, height * 0.3, width * 0.72, height * 0.48], radius=32, fill=(214, 222, 217))
        draw.rounded_rectangle([width * 0.33, height * 0.33, width * 0.53, height * 0.46], radius=16, fill=(16, 24, 22))
        draw.rounded_rectangle([width * 0.55, height * 0.33, width * 0.69, height * 0.46], radius=16, fill=(16, 24, 22))
    else:
        draw.rounded_rectangle([width * 0.16, height * 0.55, width * 0.84, body_y1], radius=44, fill=(228, 234, 230))
        draw.rounded_rectangle([width * 0.3, height * 0.43, width * 0.7, height * 0.58], radius=36, fill=(214, 222, 217))
        draw.rounded_rectangle([width * 0.34, height * 0.46, width * 0.52, height * 0.57], radius=14, fill=(16, 24, 22))
        draw.rounded_rectangle([width * 0.55, height * 0.46, width * 0.67, height * 0.57], radius=14, fill=(16, 24, 22))
    wheel_r = 66
    for cx in (width * 0.3, width * 0.7):
        draw.ellipse([cx - wheel_r, body_y1 - wheel_r + 8, cx + wheel_r, body_y1 + wheel_r + 8], fill=(10, 12, 12))
        draw.ellipse([cx - wheel_r * 0.5, body_y1 - wheel_r * 0.5 + 8, cx + wheel_r * 0.5, body_y1 + wheel_r * 0.5 + 8], fill=(120, 132, 126))
    draw.rectangle([width * 0.18, int(height * 0.78), width * 0.82, int(height * 0.79)], fill=accent)
    try:
        font_big = ImageFont.load_default(size=54)
        font_small = ImageFont.load_default(size=28)
    except TypeError:  # pragma: no cover - older Pillow
        font_big = ImageFont.load_default()
        font_small = ImageFont.load_default()
    draw.text((64, 52), "MOTORMAX AUCTIONS", fill=accent, font=font_small)
    draw.text((64, 100), title[:38], fill=(243, 247, 244), font=font_big)
    draw.text((64, 170), subtitle[:70], fill=(154, 169, 161), font=font_small)
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=86)
    return buf.getvalue()


class Command(BaseCommand):
    help = "Seed demo users, vehicles, auctions and bids for local development."

    def add_arguments(self, parser):
        parser.add_argument("--reset", action="store_true", help="Delete existing domain data before seeding.")
        parser.add_argument(
            "--password",
            default=os.environ.get("DEMO_PASSWORD", "BidderPass123!"),
            help="Password for demo accounts (override with DEMO_PASSWORD).",
        )

    def handle(self, *args, **options):
        password = options["password"]
        admin_password = os.environ.get("DEMO_ADMIN_PASSWORD", "AdminPass123!")
        if options["reset"]:
            self._reset()
        if User.objects.filter(email="admin@motormax.local").exists():
            self.stdout.write(self.style.WARNING("Demo data already exists. Use --reset to recreate it."))
            return

        admin = User.objects.create_superuser(
            email="admin@motormax.local", password=admin_password, full_name="Platform Administrator",
            phone_number="+920000000001", is_email_verified=True,
        )
        bidder1 = User.objects.create_user(
            email="bidder@motormax.local", password=password, full_name="Ayesha Khan",
            phone_number="+923001234567", is_email_verified=True,
        )
        bidder2 = User.objects.create_user(
            email="bidder2@motormax.local", password=password, full_name="Bilal Ahmed",
            phone_number="+923007654321", is_email_verified=True,
        )
        bidder3 = User.objects.create_user(
            email="bidder3@motormax.local", password=password, full_name="Sara Malik",
            phone_number="+923009998877", is_email_verified=True,
        )
        User.objects.create_user(
            email="unverified@motormax.local", password=password, full_name="Unverified User",
            is_email_verified=False,
        )

        now = timezone.now()

        vehicle_specs = [
            dict(make="Toyota", model="Corolla Altis", variant="Grande 1.8 CVT-i", year=2021, mileage=38500,
                 body_type="sedan", transmission="cvt", fuel_type="petrol", engine_capacity="1798 cc",
                 exterior_color="Attitude Black", registration_city="Lahore", location="Lahore",
                 description="Single-owner Corolla Altis Grande with full dealership service history, original paint and a spotless interior.",
                 condition_notes="Minor curb rash on rear left alloy. All electronics functional."),
            dict(make="Honda", model="Civic", variant="RS Turbo 1.5", year=2022, mileage=21400,
                 body_type="sedan", transmission="cvt", fuel_type="petrol", engine_capacity="1498 cc",
                 exterior_color="Sonic Grey Pearl", registration_city="Karachi", location="Karachi",
                 description="Low-mileage Civic RS Turbo with panoramic sunroof, ventilated seats and Honda Sensing.",
                 condition_notes="Accident-free. Factory paint throughout."),
            dict(make="Suzuki", model="Swift", variant="GLX CVT", year=2019, mileage=61200,
                 body_type="hatchback", transmission="cvt", fuel_type="petrol", engine_capacity="1197 cc",
                 exterior_color="Pearl White", registration_city="Islamabad", location="Islamabad",
                 description="Economical city hatchback with recent tyres and battery replacement.",
                 condition_notes="Small dent on front bumper, otherwise clean."),
            dict(make="Kia", model="Sportage", variant="Alpha 2.0", year=2021, mileage=47800,
                 body_type="suv", transmission="automatic", fuel_type="petrol", engine_capacity="1999 cc",
                 exterior_color="Steel Silver", registration_city="Lahore", location="Lahore",
                 description="Well-maintained family SUV with 360 camera, cruise control and push start.",
                 condition_notes="Second owner. Front brake pads replaced at 45,000 km."),
            dict(make="Toyota", model="Hilux", variant="Revo V 2.8 4x4", year=2020, mileage=88500,
                 body_type="pickup", transmission="automatic", fuel_type="diesel", engine_capacity="2755 cc",
                 exterior_color="Super White", registration_city="Peshawar", location="Peshawar",
                 description="Rugged 4x4 double-cab pickup with bed liner, tow bar and fresh off-road tyres.",
                 condition_notes="Used primarily on highway. Service book available."),
            dict(make="Hyundai", model="Tucson", variant="Ultimate AWD", year=2022, mileage=26900,
                 body_type="suv", transmission="automatic", fuel_type="petrol", engine_capacity="1999 cc",
                 exterior_color="Phantom Black", registration_city="Karachi", location="Karachi",
                 description="Top-of-the-line Tucson Ultimate with panoramic roof, ventilated leather seats and AWD.",
                 condition_notes="Showroom condition. Under manufacturer warranty."),
            dict(make="MG", model="HS", variant="Exclusive 1.5 Turbo", year=2021, mileage=33400,
                 body_type="crossover", transmission="dct", fuel_type="petrol", engine_capacity="1490 cc",
                 exterior_color="Diamond Red", registration_city="Islamabad", location="Islamabad",
                 description="Features-rich crossover with panoramic sunroof, 360 view and MG Pilot ADAS.",
                 condition_notes="Immaculate interior. Two keys included."),
            dict(make="BMW", model="3 Series", variant="320i M Sport", year=2018, mileage=71000,
                 body_type="sedan", transmission="automatic", fuel_type="petrol", engine_capacity="1998 cc",
                 exterior_color="Alpine White", registration_city="Lahore", location="Lahore",
                 description="Driver-focused sports sedan with M Sport package, Harman Kardon audio and adaptive LED headlights.",
                 condition_notes="Regularly serviced at authorised workshop. Minor stone chips on bonnet."),
        ]

        vehicles = []
        for spec in vehicle_specs:
            vehicle = Vehicle.objects.create(created_by=admin, **spec)
            title = vehicle.display_title
            for idx in range(2):
                image_bytes = make_placeholder_image(
                    title if idx == 0 else f"{vehicle.exterior_color} - View {idx + 1}",
                    f"{vehicle.registration_city} • {vehicle.mileage:,} km • {vehicle.get_transmission_display()}",
                    body_type=vehicle.body_type,
                )
                upload = SimpleUploadedFile(f"{vehicle.make}-{vehicle.model}-{idx}.jpg".replace(" ", "-").lower(),
                                            image_bytes, content_type="image/jpeg")
                add_vehicle_image(vehicle, upload, alt_text=f"{title} photo {idx + 1}")
            vehicles.append(vehicle)

        def make_auction(vehicle, *, start_at, end_at, starting_price, increment=Decimal("25000"),
                         reserve=None, featured=False, anti_sniping=True, ext=30, max_ext=3, description="",
                         publish=True):
            auction = Auction.objects.create(
                vehicle=vehicle,
                title=vehicle.display_title,
                description=description or (
                    f"{vehicle.display_title} — offered at auction with verified documentation. "
                    "Bids are binding offers to purchase subject to the auction terms."
                ),
                starting_price=Decimal(starting_price),
                current_price=Decimal(starting_price),
                minimum_increment=Decimal(increment),
                reserve_price=Decimal(reserve) if reserve else None,
                start_at=start_at,
                end_at=end_at,
                effective_end_at=end_at,
                anti_sniping_enabled=anti_sniping,
                extension_seconds=ext,
                maximum_extensions=max_ext,
                is_featured=featured,
                created_by=admin,
            )
            if publish:
                publish_auction(auction.id, actor=admin)
                auction.refresh_from_db()
            return auction

        # Live auctions (published with start in the past, then started now).
        live1 = make_auction(
            vehicles[0], start_at=now - timedelta(minutes=12), end_at=now + timedelta(hours=3),
            starting_price=Decimal("4850000"), increment=Decimal("50000"), reserve=Decimal("5200000"),
            featured=True, description="Featured auction: 2021 Corolla Altis Grande with full service history.",
        )
        live2 = make_auction(
            vehicles[1], start_at=now - timedelta(minutes=8), end_at=now + timedelta(minutes=42),
            starting_price=Decimal("7450000"), increment=Decimal("100000"), reserve=Decimal("7700000"),
            featured=True, description="2022 Honda Civic RS Turbo with Honda Sensing and panoramic roof.",
        )
        live3 = make_auction(
            vehicles[3], start_at=now - timedelta(minutes=5), end_at=now + timedelta(minutes=6),
            starting_price=Decimal("5950000"), increment=Decimal("50000"),
            featured=False, ext=60, max_ext=5, description="2021 Kia Sportage Alpha — auction ending shortly.",
        )
        live4 = make_auction(
            vehicles[2], start_at=now - timedelta(minutes=3), end_at=now + timedelta(hours=20),
            starting_price=Decimal("2890000"), increment=Decimal("25000"),
        )
        process_due_auctions(now=now)

        # Upcoming auctions
        make_auction(
            vehicles[4], start_at=now + timedelta(hours=2), end_at=now + timedelta(hours=26),
            starting_price=Decimal("6650000"), increment=Decimal("100000"), reserve=Decimal("7000000"),
            featured=True, description="2020 Toyota Hilux Revo V 4x4 double cab in excellent condition.",
        )
        make_auction(
            vehicles[5], start_at=now + timedelta(days=1), end_at=now + timedelta(days=1, hours=6),
            starting_price=Decimal("8200000"), increment=Decimal("100000"), reserve=Decimal("8500000"),
        )
        make_auction(
            vehicles[6], start_at=now + timedelta(days=2), end_at=now + timedelta(days=2, hours=8),
            starting_price=Decimal("5350000"), increment=Decimal("50000"),
        )

        # Draft auction
        make_auction(
            vehicles[7], start_at=now + timedelta(days=3), end_at=now + timedelta(days=3, hours=6),
            starting_price=Decimal("9850000"), increment=Decimal("100000"), reserve=Decimal("10200000"),
            publish=False,
        )

        # Seed live bids through the real bid engine (server-authoritative).
        from apps.bidding.services.place_bid import place_bid

        for auc, bidders, amounts in [
            (live1, [bidder2, bidder1, bidder2],
             [Decimal("4850000"), Decimal("4950000"), Decimal("5050000")]),
            (live2, [bidder1, bidder3, bidder1],
             [Decimal("7450000"), Decimal("7600000"), Decimal("7700000")]),
        ]:
            for idx, (bidder, amount) in enumerate(zip(bidders, amounts)):
                place_bid(user=bidder, auction_id=auc.id, amount=amount, idempotency_key=f"seed-{auc.id}-{idx}")

        for auc, user in [(live1, bidder1), (live2, bidder3), (live3, bidder2)]:
            AuctionParticipant.objects.get_or_create(auction=auc, user=user)
            WatchlistItem.objects.get_or_create(user=user, auction=auc)

        # Historical completed auction (SOLD).
        sold = make_auction(
            vehicles[4], start_at=now - timedelta(days=2, hours=6), end_at=now - timedelta(days=2),
            starting_price=Decimal("6200000"), increment=Decimal("50000"), reserve=Decimal("6400000"),
            publish=False,
        )
        sold.status = Auction.Status.LIVE
        sold.published_at = now - timedelta(days=2, hours=7)
        sold.current_price = Decimal("6500000")
        sold.bids_count = 2
        sold.save()
        winning = None
        for idx, (bidder, amount) in enumerate([(bidder3, Decimal("6400000")), (bidder2, Decimal("6500000"))]):
            created_bid = Bid.objects.create(auction=sold, bidder=bidder, amount=amount, status=Bid.Status.ACCEPTED,
                                             idempotency_key=f"seed-{sold.id}-{idx}")
            winning = created_bid
        sold.current_highest_bid_id = winning.id
        sold.save(update_fields=["current_highest_bid_id"])
        with transaction.atomic():
            locked = Auction.objects.select_for_update().get(pk=sold.pk)
            finalize_auction_locked(locked, reason="SCHEDULED", force=True)

        # Historical unsold (reserve not met).
        unsold = make_auction(
            vehicles[6], start_at=now - timedelta(days=4), end_at=now - timedelta(days=3, hours=18),
            starting_price=Decimal("5200000"), increment=Decimal("50000"), reserve=Decimal("5700000"),
            publish=False,
        )
        unsold.status = Auction.Status.LIVE
        unsold.published_at = now - timedelta(days=4, hours=1)
        unsold.current_price = Decimal("5350000")
        unsold.bids_count = 1
        unsold.save()
        bid = Bid.objects.create(auction=unsold, bidder=bidder1, amount=Decimal("5350000"),
                                 status=Bid.Status.ACCEPTED, idempotency_key=f"seed-{unsold.id}-0")
        unsold.current_highest_bid_id = bid.id
        unsold.save(update_fields=["current_highest_bid_id"])
        with transaction.atomic():
            locked = Auction.objects.select_for_update().get(pk=unsold.pk)
            finalize_auction_locked(locked, reason="SCHEDULED", force=True)

        # Cancelled auction
        cancelled = make_auction(
            vehicles[5], start_at=now - timedelta(hours=1), end_at=now + timedelta(hours=5),
            starting_price=Decimal("8100000"), increment=Decimal("100000"), publish=False,
        )
        publish_auction(cancelled.id, actor=admin)
        cancel_auction(cancelled.id, actor=admin, reason="Owner withdrew the vehicle before the auction opened.")

        Notification.objects.filter(user=admin).delete()
        self.stdout.write(self.style.SUCCESS("Demo data seeded."))
        self.stdout.write("  Admin:    admin@motormax.local / (DEMO_ADMIN_PASSWORD, default AdminPass123!)")
        self.stdout.write(f"  Bidders:  bidder@motormax.local, bidder2@motormax.local, bidder3@motormax.local / {password}")
        self.stdout.write("  Unverified: unverified@motormax.local")
        self.stdout.write(f"  Live auctions: {live1.id}, {live2.id}, {live3.id}, {live4.id}")
        _ = (AuctionResult, bidder_display_name)

    def _reset(self):
        with transaction.atomic():
            Notification.objects.all().delete()
            WatchlistItem.objects.all().delete()
            AuctionResult.objects.all().delete()
            from apps.audit.models import AuditLog

            AuditLog.objects.all().delete()
            Bid.objects.all().delete()
            AuctionParticipant.objects.all().delete()
            Auction.objects.all().delete()
            VehicleImage.objects.all().delete()
            Vehicle.objects.all().delete()
            User.objects.all().delete()
