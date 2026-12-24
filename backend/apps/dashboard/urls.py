from django.urls import path

from apps.dashboard import views

urlpatterns = [
    path("dashboard/", views.MyDashboardView.as_view(), name="me-dashboard"),
    path("auctions/", views.MyAuctionsView.as_view(), name="me-auctions"),
    path("bids/", views.MyBidsView.as_view(), name="me-bids"),
    path("wins/", views.MyWinsView.as_view(), name="me-wins"),
    path("watchlist/", views.WatchlistView.as_view(), name="me-watchlist"),
    path("watchlist/<uuid:auction_id>/", views.WatchlistDetailView.as_view(), name="me-watchlist-detail"),
    path("notifications/", views.NotificationListView.as_view(), name="me-notifications"),
    path("notifications/unread-count/", views.NotificationUnreadCountView.as_view(), name="me-notifications-unread"),
    path("notifications/read-all/", views.NotificationReadAllView.as_view(), name="me-notifications-read-all"),
    path("notifications/<uuid:pk>/read/", views.NotificationReadView.as_view(), name="me-notification-read"),
]
