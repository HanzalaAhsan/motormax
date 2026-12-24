from django.db.models import Case, F, IntegerField, OuterRef, Q, Subquery, When
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import generics, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.auctions.models import Auction, AuctionParticipant, AuctionResult
from apps.auctions.serializers import PublicAuctionListSerializer
from apps.bidding.models import Bid
from apps.dashboard.serializers import MyAuctionSerializer, MyBidSerializer, MyWinSerializer
from apps.notifications.models import Notification
from apps.notifications.serializers import NotificationSerializer
from apps.notifications.services.dispatch import mark_all_read, mark_read
from apps.watchlist.models import WatchlistItem
from common.exceptions import DomainError
from common.permissions import IsActiveAuthenticated
from drf_spectacular.utils import OpenApiTypes, extend_schema
from rest_framework.permissions import IsAuthenticated


class MyDashboardView(APIView):
    permission_classes = [IsActiveAuthenticated]

    @extend_schema(responses={200: OpenApiTypes.OBJECT})
    def get(self, request):
        user = request.user
        my_bid_ids = Bid.objects.filter(bidder=user).values_list("id", flat=True)
        bid_auction_ids = Bid.objects.filter(bidder=user).values_list("auction_id", flat=True).distinct()
        live_bid_auctions = Auction.objects.filter(id__in=bid_auction_ids, status=Auction.Status.LIVE)
        active_bids = live_bid_auctions.count()
        currently_leading = live_bid_auctions.filter(current_highest_bid_id__in=my_bid_ids).count()
        outbid = active_bids - currently_leading
        won = AuctionResult.objects.filter(winner=user, result_status=AuctionResult.ResultStatus.SOLD).count()
        completed_with_bids = Auction.objects.filter(
            id__in=bid_auction_ids, status=Auction.Status.COMPLETED
        ).exclude(result__winner=user)
        lost = completed_with_bids.count()
        return Response(
            {
                "auctions_joined": AuctionParticipant.objects.filter(user=user).count(),
                "active_bids": active_bids,
                "currently_leading": currently_leading,
                "outbid": outbid,
                "won": won,
                "lost": lost,
                "watchlist_count": WatchlistItem.objects.filter(user=user).count(),
                "unread_notifications": Notification.objects.filter(user=user, is_read=False).count(),
                "total_bids": Bid.objects.filter(bidder=user).count(),
                "server_time": timezone.now().isoformat().replace("+00:00", "Z"),
            }
        )


class MyAuctionsView(generics.ListAPIView):
    permission_classes = [IsActiveAuthenticated]
    serializer_class = MyAuctionSerializer

    def get_queryset(self):
        user = self.request.user
        qs = (
            Auction.objects.filter(Q(participants__user=user) | Q(bids__bidder=user))
            .distinct()
            .select_related("vehicle")
            .prefetch_related("vehicle__images", "result")
            .annotate(
                status_rank=Case(
                    When(status=Auction.Status.LIVE, then=0),
                    When(status=Auction.Status.UPCOMING, then=1),
                    default=2,
                    output_field=IntegerField(),
                )
            )
            .order_by("status_rank", "effective_end_at")
        )
        active = self.request.query_params.get("active")
        if active and active.lower() in ("1", "true", "yes"):
            qs = qs.filter(status__in=[Auction.Status.LIVE, Auction.Status.UPCOMING])
        state = (self.request.query_params.get("status") or "").upper()
        if state in Auction.Status.values:
            qs = qs.filter(status=state)
        return qs

    def list(self, request, *args, **kwargs):
        queryset = self.filter_queryset(self.get_queryset())
        page = self.paginate_queryset(queryset)
        auctions = page if page is not None else list(queryset)
        ids = [a.id for a in auctions]
        highest = {}
        for bid in Bid.objects.filter(bidder=request.user, auction_id__in=ids).order_by("amount", "created_at"):
            highest[bid.auction_id] = bid
        joined = {
            p.auction_id: p.joined_at
            for p in AuctionParticipant.objects.filter(user=request.user, auction_id__in=ids)
        }
        context = self.get_serializer_context()
        context.update({"highest_bids": highest, "latest_bids": highest, "joined_at": joined, "user": request.user})
        serializer = self.get_serializer(auctions, many=True, context=context)
        if page is not None:
            return self.get_paginated_response(serializer.data)
        return Response(serializer.data)


class MyBidsView(generics.ListAPIView):
    permission_classes = [IsActiveAuthenticated]
    serializer_class = MyBidSerializer

    def get_queryset(self):
        user = self.request.user
        qs = (
            Bid.objects.filter(bidder=user)
            .select_related("auction", "auction__vehicle", "auction__result")
            .prefetch_related("auction__vehicle__images")
            .order_by("-created_at", "-amount")
        )
        params = self.request.query_params
        auction_id = params.get("auction")
        if auction_id:
            qs = qs.filter(auction_id=auction_id)
        date_from = params.get("date_from")
        if date_from:
            qs = qs.filter(created_at__date__gte=date_from)
        date_to = params.get("date_to")
        if date_to:
            qs = qs.filter(created_at__date__lte=date_to)
        bid_status = (params.get("status") or "").upper()
        if bid_status == "LEADING":
            qs = qs.filter(auction__status=Auction.Status.LIVE, auction__current_highest_bid_id=F("id"))
        elif bid_status == "OUTBID":
            qs = qs.filter(auction__status=Auction.Status.LIVE).exclude(auction__current_highest_bid_id=F("id"))
        elif bid_status == "WON":
            qs = qs.filter(auction__result__winner=user, auction__result__result_status=AuctionResult.ResultStatus.SOLD)
        elif bid_status == "LOST":
            qs = qs.filter(auction__status=Auction.Status.COMPLETED).exclude(auction__result__winner=user)
        return qs


class MyWinsView(generics.ListAPIView):
    permission_classes = [IsActiveAuthenticated]
    serializer_class = MyWinSerializer

    def get_queryset(self):
        return (
            AuctionResult.objects.filter(winner=self.request.user, result_status=AuctionResult.ResultStatus.SOLD)
            .select_related("auction", "auction__vehicle")
            .prefetch_related("auction__vehicle__images")
            .order_by("-finalized_at")
        )


class WatchlistView(generics.ListAPIView):
    permission_classes = [IsActiveAuthenticated]
    serializer_class = PublicAuctionListSerializer

    def get_queryset(self):
        user = self.request.user
        watch_subquery = WatchlistItem.objects.filter(user=user, auction=OuterRef("pk")).values("created_at")[:1]
        return (
            Auction.objects.filter(watchlist_items__user=user)
            .exclude(status=Auction.Status.DRAFT)
            .select_related("vehicle")
            .prefetch_related("vehicle__images", "result")
            .annotate(watchlisted_at=Subquery(watch_subquery))
            .order_by("-watchlisted_at")
        )

    def get_serializer_context(self):
        context = super().get_serializer_context()
        user = self.request.user
        context["watchlisted_ids"] = {
            str(aid) for aid in WatchlistItem.objects.filter(user=user).values_list("auction_id", flat=True)
        }
        return context

    @extend_schema(request=OpenApiTypes.OBJECT, responses={201: OpenApiTypes.OBJECT})
    def post(self, request):
        auction_id = request.data.get("auction_id")
        if not auction_id:
            raise DomainError("auction_id is required.", code="VALIDATION_ERROR", status_code=400)
        auction = Auction.objects.exclude(status=Auction.Status.DRAFT).filter(pk=auction_id).first()
        if auction is None:
            raise DomainError("Auction not found.", code="AUCTION_NOT_FOUND", status_code=404)
        item, created = WatchlistItem.objects.get_or_create(user=request.user, auction=auction)
        return Response(
            {
                "id": str(item.id),
                "auction_id": str(auction.id),
                "watchlisted": True,
                "created": created,
                "created_at": item.created_at.isoformat().replace("+00:00", "Z"),
            },
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )


class WatchlistDetailView(APIView):
    permission_classes = [IsActiveAuthenticated]

    @extend_schema(responses={204: None, 200: OpenApiTypes.OBJECT})
    def delete(self, request, auction_id):
        deleted, _ = WatchlistItem.objects.filter(user=request.user, auction_id=auction_id).delete()
        if not deleted:
            return Response({"watchlisted": False, "auction_id": str(auction_id)})
        return Response(status=status.HTTP_204_NO_CONTENT)


class NotificationListView(generics.ListAPIView):
    permission_classes = [IsActiveAuthenticated]
    serializer_class = NotificationSerializer

    def get_queryset(self):
        qs = Notification.objects.filter(user=self.request.user)
        unread = self.request.query_params.get("unread")
        if unread and unread.lower() in ("1", "true", "yes"):
            qs = qs.filter(is_read=False)
        return qs


class NotificationUnreadCountView(APIView):
    permission_classes = [IsActiveAuthenticated]

    @extend_schema(responses={200: OpenApiTypes.OBJECT})
    def get(self, request):
        count = Notification.objects.filter(user=request.user, is_read=False).count()
        return Response({"unread_count": count})


class NotificationReadView(APIView):
    permission_classes = [IsActiveAuthenticated]

    @extend_schema(request=None, responses=NotificationSerializer)
    def patch(self, request, pk):
        notification = get_object_or_404(Notification, pk=pk, user=request.user)
        mark_read(notification, user=request.user)
        return Response(NotificationSerializer(notification).data)


class NotificationReadAllView(APIView):
    permission_classes = [IsActiveAuthenticated]

    @extend_schema(request=None, responses={200: OpenApiTypes.OBJECT})
    def post(self, request):
        updated = mark_all_read(request.user)
        return Response({"updated": updated, "unread_count": 0})
