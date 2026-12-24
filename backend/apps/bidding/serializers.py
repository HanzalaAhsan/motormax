from rest_framework import serializers


class PlaceBidSerializer(serializers.Serializer):
    amount = serializers.DecimalField(max_digits=14, decimal_places=2)
    idempotency_key = serializers.CharField(max_length=100, required=False, allow_blank=True, allow_null=True)


class JoinAuctionSerializer(serializers.Serializer):
    pass
