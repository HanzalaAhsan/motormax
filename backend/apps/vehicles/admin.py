from django.contrib import admin

from apps.vehicles.models import Vehicle, VehicleImage


class VehicleImageInline(admin.TabularInline):
    model = VehicleImage
    extra = 0
    readonly_fields = ("id", "created_at")


@admin.register(Vehicle)
class VehicleAdmin(admin.ModelAdmin):
    list_display = ("display_title", "make", "model", "year", "mileage", "body_type", "is_archived", "created_at")
    list_filter = ("is_archived", "body_type", "transmission", "fuel_type")
    search_fields = ("make", "model", "variant", "registration_city", "location")
    readonly_fields = ("id", "created_at", "updated_at", "archived_at")
    inlines = [VehicleImageInline]


@admin.register(VehicleImage)
class VehicleImageAdmin(admin.ModelAdmin):
    list_display = ("id", "vehicle", "is_primary", "sort_order", "created_at")
    list_filter = ("is_primary",)
    readonly_fields = ("id", "created_at")
