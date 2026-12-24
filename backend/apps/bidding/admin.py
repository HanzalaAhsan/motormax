from django.contrib import admin

from apps.bidding.models import Bid


@admin.register(Bid)
class BidAdmin(admin.ModelAdmin):
    list_display = ("auction", "bidder", "amount", "status", "created_at")
    list_filter = ("status",)
    search_fields = ("auction__title", "bidder__email")
    readonly_fields = [f.name for f in Bid._meta.fields]

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False
