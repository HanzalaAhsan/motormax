from datetime import timedelta

from django.db import transaction
from django.utils import timezone
from rest_framework import serializers

from apps.auctions.models import Auction, AuctionResult
from apps.vehicles.models import Vehicle
from apps.vehicles.serializers import VehicleDetailSerializer, VehicleSummarySerializer
from common.utilities import MoneyError, iso_z, parse_money


class PublicResultSerializer(serializers.ModelSerializer):
    result_status_display = serializers.CharField(source="get_result_status_display", read_only=True)

    class Meta:
        model = AuctionResult
        fields = [
            "result_status",
            "result_status_display",
            "final_amount",
            "finalized_at",
            "finalization_reason",
        ]


class PublicAuctionListSerializer(serializers.ModelSerializer):
    vehicle = VehicleSummarySerializer(read_only=True)
    minimum_next_bid = serializers.DecimalField(max_digits=14, decimal_places=2, read_only=True)
    has_bids = serializers.BooleanField(read_only=True)
    result = serializers.SerializerMethodField()
    server_time = serializers.SerializerMethodField()
    is_watchlisted = serializers.SerializerMethodField()
    has_reserve = serializers.SerializerMethodField()
    participants_count = serializers.SerializerMethodField()

    class Meta:
        model = Auction
        fields = [
            "id",
            "title",
            "status",
            "currency",
            "starting_price",
            "current_price",
            "minimum_next_bid",
            "minimum_increment",
            "has_bids",
            "has_reserve",
            "bids_count",
            "participants_count",
            "is_featured",
            "start_at",
            "end_at",
            "effective_end_at",
            "anti_sniping_enabled",
            "extension_seconds",
            "maximum_extensions",
            "extension_count",
            "published_at",
            "closed_at",
            "created_at",
            "vehicle",
            "result",
            "is_watchlisted",
            "server_time",
        ]

    def get_result(self, obj):
        try:
            result = obj.result
        except AuctionResult.DoesNotExist:
            return None
        return PublicResultSerializer(result).data

    def get_server_time(self, obj):
        return iso_z(timezone.now())

    def get_has_reserve(self, obj):
        return obj.reserve_price is not None

    def get_is_watchlisted(self, obj):
        ids = self.context.get("watchlisted_ids")
        if ids is None:
            return False
        return str(obj.id) in ids

    def get_participants_count(self, obj):
        annotated = getattr(obj, "participants_count", None)
        if annotated is not None:
            return annotated
        return None


class PublicAuctionDetailSerializer(PublicAuctionListSerializer):
    # Detail pages need the full vehicle record: gallery images, description,
    # condition notes and engine capacity. List endpoints keep the lighter summary.
    vehicle = VehicleDetailSerializer(read_only=True)

    class Meta(PublicAuctionListSerializer.Meta):
        fields = PublicAuctionListSerializer.Meta.fields + ["description", "terms_version"]


class PublicBidSerializer(serializers.Serializer):
    id = serializers.UUIDField(read_only=True)
    amount = serializers.DecimalField(max_digits=14, decimal_places=2, read_only=True)
    created_at = serializers.DateTimeField(read_only=True)
    display_name = serializers.SerializerMethodField()

    def get_display_name(self, obj):
        from common.utilities import bidder_display_name

        return bidder_display_name(obj.bidder_id)


class AdminAuctionSerializer(serializers.ModelSerializer):
    vehicle = VehicleSummarySerializer(read_only=True)
    minimum_next_bid = serializers.DecimalField(max_digits=14, decimal_places=2, read_only=True)
    result = PublicResultSerializer(read_only=True)
    created_by_email = serializers.EmailField(source="created_by.email", read_only=True, default=None)
    last_bid_at = serializers.SerializerMethodField()

    class Meta:
        model = Auction
        fields = [
            "id",
            "vehicle",
            "title",
            "description",
            "status",
            "currency",
            "starting_price",
            "current_price",
            "minimum_increment",
            "minimum_next_bid",
            "reserve_price",
            "start_at",
            "end_at",
            "effective_end_at",
            "anti_sniping_enabled",
            "extension_seconds",
            "maximum_extensions",
            "extension_count",
            "is_featured",
            "terms_version",
            "current_highest_bid_id",
            "bids_count",
            "last_bid_at",
            "created_by",
            "created_by_email",
            "published_at",
            "closed_at",
            "result",
            "created_at",
            "updated_at",
        ]
        read_only_fields = fields

    def get_last_bid_at(self, obj):
        annotated = getattr(obj, "last_bid_at", None)
        if annotated is None:
            annotated = (
                obj.bids.order_by("-created_at").values_list("created_at", flat=True).first()
            )
        if annotated is None:
            return None
        return iso_z(annotated)


class AdminAuctionWriteSerializer(serializers.Serializer):
    vehicle_id = serializers.UUIDField()
    title = serializers.CharField(max_length=220, required=False, allow_blank=True)
    description = serializers.CharField(required=False, allow_blank=True)
    currency = serializers.CharField(max_length=3, required=False, default="PKR")
    starting_price = serializers.DecimalField(max_digits=14, decimal_places=2)
    minimum_increment = serializers.DecimalField(max_digits=14, decimal_places=2, default=1000)
    reserve_price = serializers.DecimalField(max_digits=14, decimal_places=2, required=False, allow_null=True)
    start_at = serializers.DateTimeField()
    end_at = serializers.DateTimeField()
    anti_sniping_enabled = serializers.BooleanField(required=False, default=True)
    extension_seconds = serializers.IntegerField(min_value=1, max_value=3600, required=False, default=30)
    maximum_extensions = serializers.IntegerField(min_value=0, max_value=100, required=False, allow_null=True, default=None)
    is_featured = serializers.BooleanField(required=False, default=False)
    terms_version = serializers.CharField(max_length=40, required=False, default="v1")

    def validate_currency(self, value):
        value = value.strip().upper()
        if len(value) != 3 or not value.isalpha():
            raise serializers.ValidationError("Use a 3-letter ISO currency code, e.g. PKR.")
        return value

    def validate(self, attrs):
        errors = {}
        instance = self.instance
        vehicle_id = attrs.get("vehicle_id")
        if vehicle_id is not None:
            vehicle = Vehicle.objects.filter(pk=vehicle_id).first()
            if vehicle is None:
                errors["vehicle_id"] = "Vehicle not found."
            elif vehicle.is_archived and (instance is None or str(instance.vehicle_id) != str(vehicle.id)):
                errors["vehicle_id"] = "Archived vehicles cannot be attached to an auction."
        start_at = attrs.get("start_at", getattr(instance, "start_at", None))
        end_at = attrs.get("end_at", getattr(instance, "end_at", None))
        if start_at and end_at and end_at <= start_at:
            errors["end_at"] = "End time must be after start time."
        starting_price = attrs.get("starting_price", getattr(instance, "starting_price", None))
        minimum_increment = attrs.get("minimum_increment", getattr(instance, "minimum_increment", None))
        reserve_price = attrs.get("reserve_price", getattr(instance, "reserve_price", None))
        if starting_price is not None and starting_price <= 0:
            errors["starting_price"] = "Starting price must be greater than zero."
        if minimum_increment is not None and minimum_increment <= 0:
            errors["minimum_increment"] = "Minimum bid increment must be greater than zero."
        if reserve_price is not None and starting_price is not None and reserve_price < starting_price:
            errors["reserve_price"] = "Reserve price cannot be lower than the starting price."
        if errors:
            raise serializers.ValidationError(errors)
        return attrs

    def _vehicle(self, vehicle_id):
        return Vehicle.objects.get(pk=vehicle_id)

    def create(self, validated_data):
        from apps.audit.services.logging import log_action

        vehicle = self._vehicle(validated_data.pop("vehicle_id"))
        actor = self.context["request"].user
        end_at = validated_data["end_at"]
        title = validated_data.pop("title", "") or vehicle.display_title
        auction = Auction.objects.create(
            vehicle=vehicle,
            title=title,
            effective_end_at=end_at,
            current_price=validated_data["starting_price"],
            created_by=actor,
            **validated_data,
        )
        log_action(
            actor=actor,
            action="AUCTION_CREATED",
            entity_type="Auction",
            entity_id=auction.id,
            after={
                "status": auction.status,
                "vehicle_id": vehicle.id,
                "starting_price": auction.starting_price,
                "minimum_increment": auction.minimum_increment,
                "reserve_price": auction.reserve_price,
                "start_at": auction.start_at,
                "end_at": auction.end_at,
            },
        )
        return auction

    def update(self, instance, validated_data):
        from apps.audit.services.logging import log_action

        request = self.context["request"]
        actor = request.user
        with transaction.atomic():
            auction = Auction.objects.select_for_update().select_related("vehicle").get(pk=instance.pk)
            critical_fields = {
                "starting_price",
                "minimum_increment",
                "reserve_price",
                "start_at",
                "end_at",
                "currency",
                "vehicle_id",
                "terms_version",
            }
            attempted_critical = {k for k in validated_data if k in critical_fields}
            critical_locked = auction.bids_count > 0 or auction.status in (
                Auction.Status.LIVE,
                Auction.Status.COMPLETED,
                Auction.Status.UNSOLD,
                Auction.Status.CANCELLED,
            )
            if critical_locked and attempted_critical:
                raise serializers.ValidationError(
                    {
                        "detail": (
                            "Starting price, increment, reserve, currency, schedule and vehicle are locked "
                            "once bidding has started or bids exist."
                        )
                    }
                )
            if auction.status in Auction.ENDED_STATUSES:
                raise serializers.ValidationError({"detail": "Ended auctions cannot be edited."})
            before = {
                "title": auction.title,
                "description": auction.description,
                "starting_price": auction.starting_price,
                "minimum_increment": auction.minimum_increment,
                "reserve_price": auction.reserve_price,
                "start_at": auction.start_at,
                "end_at": auction.end_at,
                "effective_end_at": auction.effective_end_at,
                "anti_sniping_enabled": auction.anti_sniping_enabled,
                "extension_seconds": auction.extension_seconds,
                "maximum_extensions": auction.maximum_extensions,
                "is_featured": auction.is_featured,
            }
            changed = {}
            for field, value in validated_data.items():
                if field == "vehicle_id":
                    if str(auction.vehicle_id) != str(value):
                        auction.vehicle = self._vehicle(value)
                    continue
                if getattr(auction, field) != value:
                    setattr(auction, field, value)
                    changed[field] = value
            if auction.title == "":
                auction.title = auction.vehicle.display_title
            if {"start_at", "end_at"} & set(changed.keys()) and auction.bids_count == 0:
                auction.effective_end_at = auction.end_at
                changed["effective_end_at"] = auction.end_at
            auction.save()
            if changed:
                log_action(
                    actor=actor,
                    action="AUCTION_UPDATED",
                    entity_type="Auction",
                    entity_id=auction.id,
                    before=before,
                    after={
                        "title": auction.title,
                        "description": auction.description,
                        "starting_price": auction.starting_price,
                        "minimum_increment": auction.minimum_increment,
                        "reserve_price": auction.reserve_price,
                        "start_at": auction.start_at,
                        "end_at": auction.end_at,
                        "effective_end_at": auction.effective_end_at,
                        "anti_sniping_enabled": auction.anti_sniping_enabled,
                        "extension_seconds": auction.extension_seconds,
                        "maximum_extensions": auction.maximum_extensions,
                        "is_featured": auction.is_featured,
                    },
                    reason="Admin update",
                )
        return auction


class AdminBidSerializer(serializers.Serializer):
    id = serializers.UUIDField(read_only=True)
    auction_id = serializers.UUIDField(read_only=True)
    bidder_id = serializers.UUIDField(read_only=True)
    bidder_email = serializers.SerializerMethodField()
    bidder_name = serializers.SerializerMethodField()
    amount = serializers.DecimalField(max_digits=14, decimal_places=2, read_only=True)
    status = serializers.CharField(read_only=True)
    idempotency_key = serializers.CharField(read_only=True, allow_null=True)
    created_at = serializers.DateTimeField(read_only=True)
    request_metadata = serializers.JSONField(read_only=True)

    def get_bidder_email(self, obj):
        return obj.bidder.email if obj.bidder_id and hasattr(obj, "bidder") else None

    def get_bidder_name(self, obj):
        return obj.bidder.full_name if obj.bidder_id and hasattr(obj, "bidder") else None
