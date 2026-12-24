from django.contrib import admin

from apps.auctions.models import Auction, AuctionParticipant, AuctionResult


class AuctionParticipantInline(admin.TabularInline):
    model = AuctionParticipant
    extra = 0
    readonly_fields = ("id", "joined_at", "last_seen_at")


@admin.register(Auction)
class AuctionAdmin(admin.ModelAdmin):
    list_display = ("title", "status", "vehicle", "currency", "current_price", "start_at", "effective_end_at", "bids_count")
    list_filter = ("status", "is_featured", "anti_sniping_enabled", "currency")
    search_fields = ("title", "vehicle__make", "vehicle__model")
    readonly_fields = (
        "id",
        "current_price",
        "current_highest_bid_id",
        "bids_count",
        "extension_count",
        "published_at",
        "closed_at",
        "created_at",
        "updated_at",
    )
    inlines = [AuctionParticipantInline]


@admin.register(AuctionParticipant)
class AuctionParticipantAdmin(admin.ModelAdmin):
    list_display = ("auction", "user", "joined_at")
    search_fields = ("user__email", "auction__title")
    readonly_fields = ("id", "joined_at")


@admin.register(AuctionResult)
class AuctionResultAdmin(admin.ModelAdmin):
    list_display = ("auction", "result_status", "winner", "final_amount", "finalized_at")
    list_filter = ("result_status",)
    search_fields = ("auction__title", "winner__email")
    readonly_fields = [f.name for f in AuctionResult._meta.fields]

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False
