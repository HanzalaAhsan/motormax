from django.conf import settings
from django.utils import timezone
from rest_framework import serializers

from apps.auctions.models import Auction, AuctionResult
from apps.auctions.serializers import PublicResultSerializer
from apps.vehicles.serializers import VehicleSummarySerializer


class MyAuctionSerializer(serializers.ModelSerializer):
    vehicle = VehicleSummarySerializer(read_only=True)
    minimum_next_bid = serializers.DecimalField(max_digits=14, decimal_places=2, read_only=True)
    has_bids = serializers.BooleanField(read_only=True)
    result = serializers.SerializerMethodField()
    my_latest_bid = serializers.SerializerMethodField()
    my_highest_bid = serializers.SerializerMethodField()
    is_leading = serializers.SerializerMethodField()
    is_outbid = serializers.SerializerMethodField()
    my_status = serializers.SerializerMethodField()
    joined_at = serializers.SerializerMethodField()
    server_time = serializers.SerializerMethodField()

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
            "has_bids",
            "bids_count",
            "start_at",
            "end_at",
            "effective_end_at",
            "published_at",
            "closed_at",
            "vehicle",
            "result",
            "my_latest_bid",
            "my_highest_bid",
            "is_leading",
            "is_outbid",
            "my_status",
            "joined_at",
            "server_time",
        ]

    def get_server_time(self, obj):
        from common.utilities import iso_z

        return iso_z(timezone.now())

    def get_result(self, obj):
        try:
            result = obj.result
        except AuctionResult.DoesNotExist:
            return None
        return PublicResultSerializer(result).data

    def _my_bid(self, obj):
        return self.context.get("latest_bids", {}).get(obj.id)

    def _my_highest(self, obj):
        return self.context.get("highest_bids", {}).get(obj.id)

    def get_my_latest_bid(self, obj):
        bid = self._my_highest(obj)
        if bid is None:
            return None
        return {
            "id": str(bid.id),
            "amount": format(bid.amount, "f"),
            "created_at": bid.created_at.isoformat().replace("+00:00", "Z"),
        }

    def get_my_highest_bid(self, obj):
        bid = self._my_highest(obj)
        return format(bid.amount, "f") if bid else None

    def _leading(self, obj):
        if obj.status != Auction.Status.LIVE or not obj.current_highest_bid_id:
            return False
        bid = self._my_highest(obj)
        return bool(bid and str(bid.id) == str(obj.current_highest_bid_id))

    def get_is_leading(self, obj):
        return self._leading(obj)

    def get_is_outbid(self, obj):
        bid = self._my_highest(obj)
        return bool(bid is not None and obj.status == Auction.Status.LIVE and not self._leading(obj))

    def get_my_status(self, obj):
        bid = self._my_highest(obj)
        if obj.status == Auction.Status.LIVE:
            if bid is None:
                return "JOINED"
            return "LEADING" if self._leading(obj) else "OUTBID"
        if obj.status == Auction.Status.UPCOMING:
            return "UPCOMING"
        if obj.status == Auction.Status.CANCELLED:
            return "CANCELLED"
        try:
            result = obj.result
        except AuctionResult.DoesNotExist:
            return obj.status
        if result.result_status == AuctionResult.ResultStatus.SOLD:
            user = self.context.get("user")
            if user is not None and result.winner_id == user.id:
                return "WON"
            return "LOST"
        if result.result_status == AuctionResult.ResultStatus.CANCELLED:
            return "CANCELLED"
        return "NOT_SOLD"

    def get_joined_at(self, obj):
        joined = self.context.get("joined_at", {}).get(obj.id)
        return joined.isoformat().replace("+00:00", "Z") if joined else None


class MyBidSerializer(serializers.Serializer):
    id = serializers.UUIDField(read_only=True)
    auction_id = serializers.UUIDField(read_only=True)
    amount = serializers.DecimalField(max_digits=14, decimal_places=2, read_only=True)
    created_at = serializers.DateTimeField(read_only=True)
    status = serializers.CharField(read_only=True)
    bid_status = serializers.SerializerMethodField()
    auction = serializers.SerializerMethodField()
    auction_result = serializers.SerializerMethodField()

    def _auction(self, obj):
        return obj.auction

    def get_auction(self, obj):
        auction = obj.auction
        vehicle = auction.vehicle
        from apps.vehicles.serializers import absolute_url

        primary = vehicle.primary_image
        return {
            "id": str(auction.id),
            "title": auction.title,
            "status": auction.status,
            "currency": auction.currency,
            "current_price": format(auction.current_price, "f"),
            "minimum_next_bid": format(auction.minimum_next_bid, "f"),
            "effective_end_at": auction.effective_end_at.isoformat().replace("+00:00", "Z"),
            "vehicle": {
                "id": str(vehicle.id),
                "title": vehicle.display_title,
                "primary_image": absolute_url(self.context.get("request"), primary.image) if primary else None,
            },
        }

    def get_bid_status(self, obj):
        auction = obj.auction
        if auction.status == Auction.Status.LIVE:
            return "LEADING" if str(auction.current_highest_bid_id) == str(obj.id) else "OUTBID"
        if auction.status == Auction.Status.CANCELLED:
            return "CANCELLED"
        if auction.status in (Auction.Status.COMPLETED, Auction.Status.UNSOLD):
            try:
                result = auction.result
            except AuctionResult.DoesNotExist:
                return "ENDED"
            if result.result_status == AuctionResult.ResultStatus.SOLD:
                return "WON" if result.winning_bid_id == obj.id else "LOST"
            if result.result_status == AuctionResult.ResultStatus.CANCELLED:
                return "CANCELLED"
            return "NOT_SOLD"
        return auction.status

    def get_auction_result(self, obj):
        try:
            result = obj.auction.result
        except AuctionResult.DoesNotExist:
            return None
        return result.result_status


class MyWinSerializer(serializers.ModelSerializer):
    auction_id = serializers.UUIDField(read_only=True)
    auction = serializers.SerializerMethodField()
    result_status_display = serializers.CharField(source="get_result_status_display", read_only=True)
    next_steps = serializers.SerializerMethodField()

    class Meta:
        model = AuctionResult
        fields = [
            "id",
            "auction_id",
            "auction",
            "final_amount",
            "result_status",
            "result_status_display",
            "finalized_at",
            "next_steps",
        ]

    def get_auction(self, obj):
        auction = obj.auction
        vehicle = auction.vehicle
        from apps.vehicles.serializers import absolute_url

        primary = vehicle.primary_image
        return {
            "id": str(auction.id),
            "title": auction.title,
            "currency": auction.currency,
            "closed_at": auction.closed_at.isoformat().replace("+00:00", "Z") if auction.closed_at else None,
            "vehicle": {
                "id": str(vehicle.id),
                "title": vehicle.display_title,
                "primary_image": absolute_url(self.context.get("request"), primary.image) if primary else None,
                "location": vehicle.location,
            },
        }

    def get_next_steps(self, obj):
        return getattr(
            settings,
            "WINNER_NEXT_STEPS",
            "Our auctions team will contact you to confirm the sale and complete settlement. "
            "No payment is collected on this platform.",
        )
