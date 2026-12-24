from django.contrib import admin

from apps.watchlist.models import WatchlistItem


@admin.register(WatchlistItem)
class WatchlistItemAdmin(admin.ModelAdmin):
    list_display = ("user", "auction", "created_at")
    search_fields = ("user__email", "auction__title")
    readonly_fields = ("id", "created_at")
