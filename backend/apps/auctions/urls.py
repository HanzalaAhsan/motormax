from django.urls import path

from apps.auctions import views as auction_views
from apps.bidding import views as bidding_views

urlpatterns = [
    path("live/", auction_views.AuctionLiveListView.as_view(), name="auctions-live"),
    path("upcoming/", auction_views.AuctionUpcomingListView.as_view(), name="auctions-upcoming"),
    path("past/", auction_views.AuctionPastListView.as_view(), name="auctions-past"),
    path("featured/", auction_views.AuctionFeaturedListView.as_view(), name="auctions-featured"),
    path("filters/", auction_views.AuctionFilterOptionsView.as_view(), name="auctions-filters"),
    path("<uuid:pk>/", auction_views.AuctionDetailView.as_view(), name="auction-detail"),
    path("<uuid:pk>/bids/", bidding_views.AuctionBidsView.as_view(), name="auction-bids"),
    path("<uuid:pk>/join/", bidding_views.JoinAuctionView.as_view(), name="auction-join"),
]
