from datetime import date

from rest_framework import serializers

from apps.vehicles.models import Vehicle, VehicleImage


def absolute_url(request, file_field):
    if not file_field:
        return None
    try:
        url = file_field.url
    except ValueError:
        return None
    if request is not None:
        return request.build_absolute_uri(url)
    return url


class VehicleImageSerializer(serializers.ModelSerializer):
    url = serializers.SerializerMethodField()

    class Meta:
        model = VehicleImage
        fields = ["id", "url", "alt_text", "is_primary", "sort_order", "created_at"]
        read_only_fields = fields

    def get_url(self, obj):
        return absolute_url(self.context.get("request"), obj.image)


class VehicleSummarySerializer(serializers.ModelSerializer):
    title = serializers.CharField(source="display_title", read_only=True)
    primary_image = serializers.SerializerMethodField()

    class Meta:
        model = Vehicle
        fields = [
            "id",
            "make",
            "model",
            "variant",
            "year",
            "mileage",
            "transmission",
            "fuel_type",
            "body_type",
            "exterior_color",
            "registration_city",
            "location",
            "title",
            "primary_image",
        ]

    def get_primary_image(self, obj):
        image = obj.primary_image
        if image is None:
            return None
        return absolute_url(self.context.get("request"), image.image)


class VehicleDetailSerializer(serializers.ModelSerializer):
    title = serializers.CharField(source="display_title", read_only=True)
    images = VehicleImageSerializer(many=True, read_only=True)
    primary_image = serializers.SerializerMethodField()

    class Meta:
        model = Vehicle
        fields = [
            "id",
            "make",
            "model",
            "variant",
            "year",
            "mileage",
            "transmission",
            "fuel_type",
            "engine_capacity",
            "body_type",
            "exterior_color",
            "registration_city",
            "location",
            "description",
            "condition_notes",
            "title",
            "primary_image",
            "images",
            "is_archived",
            "created_at",
            "updated_at",
        ]

    def get_primary_image(self, obj):
        image = obj.primary_image
        if image is None:
            return None
        return absolute_url(self.context.get("request"), image.image)


class VehicleWriteSerializer(serializers.ModelSerializer):
    class Meta:
        model = Vehicle
        fields = [
            "make",
            "model",
            "variant",
            "year",
            "mileage",
            "transmission",
            "fuel_type",
            "engine_capacity",
            "body_type",
            "exterior_color",
            "registration_city",
            "location",
            "description",
            "condition_notes",
        ]

    def validate_make(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError("Make is required.")
        return value

    def validate_model(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError("Model is required.")
        return value

    def validate_year(self, value):
        max_year = date.today().year + 1
        if value < 1950 or value > max_year:
            raise serializers.ValidationError(f"Year must be between 1950 and {max_year}.")
        return value

    def validate_mileage(self, value):
        if value < 0:
            raise serializers.ValidationError("Mileage cannot be negative.")
        if value > 3_000_000:
            raise serializers.ValidationError("Mileage looks unrealistic.")
        return value
