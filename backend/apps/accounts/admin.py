from django.contrib import admin
from django.contrib.auth.admin import UserAdmin as BaseUserAdmin
from django.contrib.auth.forms import UserCreationForm, UserChangeForm

from apps.accounts.models import User


class CustomUserCreationForm(UserCreationForm):
    class Meta:
        model = User
        fields = ("email", "full_name", "phone_number", "is_email_verified", "is_staff")


class CustomUserChangeForm(UserChangeForm):
    class Meta:
        model = User
        fields = "__all__"


@admin.register(User)
class UserAdmin(BaseUserAdmin):
    add_form = CustomUserCreationForm
    form = CustomUserChangeForm
    model = User
    ordering = ("-date_joined",)
    list_display = ("email", "full_name", "is_email_verified", "is_staff", "is_active", "date_joined")
    list_filter = ("is_staff", "is_active", "is_email_verified", "is_superuser")
    search_fields = ("email", "full_name", "phone_number")
    readonly_fields = ("id", "date_joined", "created_at", "updated_at", "last_login")
    fieldsets = (
        (None, {"fields": ("id", "email", "password")}),
        ("Profile", {"fields": ("full_name", "phone_number")}),
        ("Permissions", {"fields": ("is_active", "is_staff", "is_superuser", "is_email_verified", "groups", "user_permissions")}),
        ("Moderation", {"fields": ("suspended_at", "suspension_reason")}),
        ("Notification preferences", {"fields": ("notify_outbid", "notify_bid_accepted", "notify_auction_start", "notify_results")}),
        ("Important dates", {"fields": ("last_login", "date_joined", "created_at", "updated_at")}),
    )
    add_fieldsets = (
        (
            None,
            {
                "classes": ("wide",),
                "fields": ("email", "full_name", "phone_number", "password1", "password2", "is_staff", "is_email_verified"),
            },
        ),
    )
