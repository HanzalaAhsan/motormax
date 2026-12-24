from django.urls import include, path

from apps.auctions.views import InternalTickView

urlpatterns = [
    path("internal/tick/", InternalTickView.as_view(), name="internal-tick"),
    path("auth/", include("apps.accounts.urls")),
    path("auctions/", include("apps.auctions.urls")),
    path("vehicles/", include("apps.vehicles.urls")),
    path("me/", include("apps.dashboard.urls")),
    path("admin/", include("apps.dashboard.admin_urls")),
]
