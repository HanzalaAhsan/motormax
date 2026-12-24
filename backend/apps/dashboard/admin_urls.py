from django.urls import include, path
from rest_framework.routers import DefaultRouter

from apps.dashboard import admin_views

router = DefaultRouter()
router.register("vehicles", admin_views.AdminVehicleViewSet, basename="admin-vehicles")
router.register("auctions", admin_views.AdminAuctionViewSet, basename="admin-auctions")

urlpatterns = [
    path("dashboard/", admin_views.AdminDashboardView.as_view(), name="admin-dashboard"),
    path("users/", admin_views.AdminUserListView.as_view(), name="admin-users"),
    path("users/<uuid:pk>/", admin_views.AdminUserDetailView.as_view(), name="admin-user-detail"),
    path("users/<uuid:pk>/status/", admin_views.AdminUserStatusView.as_view(), name="admin-user-status"),
    path("audit-logs/", admin_views.AdminAuditLogListView.as_view(), name="admin-audit-logs"),
    path("bids/", admin_views.AdminBidMonitorView.as_view(), name="admin-bids"),
    path("", include(router.urls)),
]
