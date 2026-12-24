from rest_framework.permissions import BasePermission


class IsActiveAuthenticated(BasePermission):
    """Authenticated, active account. Suspended (inactive) users are rejected immediately."""

    message = "Authentication is required."
    code = "AUTHENTICATION_REQUIRED"

    def has_permission(self, request, view):
        user = request.user
        if not (user and user.is_authenticated and user.is_active):
            return False
        if getattr(user, "suspended_at", None) is not None:
            self.message = "Your account has been suspended. Please contact support."
            self.code = "ACCOUNT_SUSPENDED"
            return False
        return True


class IsVerifiedBidder(BasePermission):
    """Automatic bidder eligibility: active, email-verified, not suspended."""

    message = "Only active, email-verified accounts can bid."
    code = "BIDDER_NOT_ELIGIBLE"

    def has_permission(self, request, view):
        user = request.user
        if not (user and user.is_authenticated and user.is_active):
            return False
        if not getattr(user, "is_email_verified", False):
            self.message = "Please verify your email address before bidding."
            self.code = "EMAIL_NOT_VERIFIED"
            return False
        if getattr(user, "suspended_at", None) is not None:
            self.message = "Your account is suspended."
            self.code = "ACCOUNT_SUSPENDED"
            return False
        return True


class IsAdminRole(BasePermission):
    """Platform administrator: active staff account."""

    message = "Administrator access is required."
    code = "ADMIN_REQUIRED"

    def has_permission(self, request, view):
        user = request.user
        return bool(user and user.is_authenticated and user.is_active and user.is_staff)


class AdminModelPermission(IsAdminRole):
    """Checks granular Django model permissions for admin endpoints.

    Views expose `get_required_perms()` or `required_perms`. Superusers bypass
    the granular check; staff users need the listed Django permissions.
    """

    message = "You do not have permission to perform this action."
    code = "PERMISSION_DENIED"

    def has_permission(self, request, view):
        if not super().has_permission(request, view):
            return False
        user = request.user
        if user.is_superuser:
            return True
        perms = None
        getter = getattr(view, "get_required_perms", None)
        if callable(getter):
            perms = getter()
        if perms is None:
            perms = getattr(view, "required_perms", [])
        if isinstance(perms, str):
            perms = [perms]
        return all(user.has_perm(p) for p in perms)
