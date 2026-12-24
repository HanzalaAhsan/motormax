from rest_framework import serializers

from apps.accounts.models import User
from apps.audit.serializers import AuditLogSerializer
from apps.auctions.serializers import AdminAuctionSerializer


class AdminUserSerializer(serializers.ModelSerializer):
    is_suspended = serializers.BooleanField(read_only=True)
    can_bid = serializers.BooleanField(read_only=True)
    bids_count = serializers.SerializerMethodField()
    won_count = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = [
            "id",
            "email",
            "full_name",
            "phone_number",
            "is_active",
            "is_email_verified",
            "is_staff",
            "is_superuser",
            "is_suspended",
            "can_bid",
            "suspended_at",
            "suspension_reason",
            "notify_outbid",
            "notify_auction_start",
            "notify_results",
            "date_joined",
            "created_at",
            "bids_count",
            "won_count",
        ]
        read_only_fields = fields

    def get_bids_count(self, obj):
        annotated = getattr(obj, "bids_count_annotated", None)
        if annotated is not None:
            return annotated
        return obj.bids.count()

    def get_won_count(self, obj):
        annotated = getattr(obj, "won_count_annotated", None)
        if annotated is not None:
            return annotated
        return obj.won_auctions.count()


class AdminUserStatusSerializer(serializers.Serializer):
    action = serializers.ChoiceField(choices=["suspend", "reactivate"])
    reason = serializers.CharField(required=False, allow_blank=True, max_length=500)

    def validate(self, attrs):
        if attrs["action"] == "suspend" and not attrs.get("reason", "").strip():
            raise serializers.ValidationError({"reason": "A reason is required to suspend an account."})
        return attrs


class AdminCancelAuctionSerializer(serializers.Serializer):
    reason = serializers.CharField(max_length=500)


class AdminCloseAuctionSerializer(serializers.Serializer):
    reason = serializers.CharField(max_length=500)


__all__ = [
    "AdminUserSerializer",
    "AdminUserStatusSerializer",
    "AdminCancelAuctionSerializer",
    "AdminCloseAuctionSerializer",
    "AdminAuctionSerializer",
    "AuditLogSerializer",
]
