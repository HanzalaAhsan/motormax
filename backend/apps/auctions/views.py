import hmac
from datetime import datetime, time

from django.conf import settings
from django.db.models import Case, Count, IntegerField, Q, When
from django.http import Http404
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import generics, serializers
from rest_framework.exceptions import APIException
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView
from drf_spectacular.utils import OpenApiTypes, extend_schema

from apps.auctions.models import Auction
from apps.auctions.serializers import (
    PublicAuctionDetailSerializer,
    PublicAuctionListSerializer,
    PublicBidSerializer,
)
from apps.bidding.models import Bid
from apps.watchlist.models import WatchlistItem
from apps.vehicles.models import Vehicle

AUCTION_ORDERINGS = {
    "ending_soon": "effective_end_at",
    "ending_latest": "-effective_end_at",
    "newest": "-published_at",
    "oldest": "published_at",
    "starting_soon": "start_at",
    "highest_bid": "-current_price",
    "lowest_bid": "current_price",
    "recently_ended": "-closed_at",
}


def parse_date_param(value):
    if not value:
        return None
    try:
        return datetime.strptime(value, "%Y-%m-%d").date()
    except (ValueError, TypeError):
        return None


def apply_auction_filters(queryset, params, default_ordering="ending_soon"):
    q = (params.get("q") or params.get("search") or "").strip()
    if q:
        queryset = queryset.filter(
            Q(title__icontains=q)
            | Q(vehicle__make__icontains=q)
            | Q(vehicle__model__icontains=q)
            | Q(vehicle__variant__icontains=q)
            | Q(vehicle__registration_city__icontains=q)
            | Q(vehicle__location__icontains=q)
        )
    make = (params.get("make") or "").strip()
    if make:
        queryset = queryset.filter(vehicle__make__iexact=make)
    model = (params.get("model") or "").strip()
    if model:
        queryset = queryset.filter(vehicle__model__iexact=model)
    year = params.get("year")
    if year and str(year).isdigit():
        queryset = queryset.filter(vehicle__year=int(year))
    year_min = params.get("year_min")
    if year_min and str(year_min).isdigit():
        queryset = queryset.filter(vehicle__year__gte=int(year_min))
    year_max = params.get("year_max")
    if year_max and str(year_max).isdigit():
        queryset = queryset.filter(vehicle__year__lte=int(year_max))
    body_type = (params.get("body_type") or "").strip()
    if body_type:
        queryset = queryset.filter(vehicle__body_type=body_type)
    transmission = (params.get("transmission") or "").strip()
    if transmission:
        queryset = queryset.filter(vehicle__transmission=transmission)
    fuel_type = (params.get("fuel_type") or "").strip()
    if fuel_type:
        queryset = queryset.filter(vehicle__fuel_type=fuel_type)
    location = (params.get("location") or "").strip()
    if location:
        queryset = queryset.filter(
            Q(vehicle__location__icontains=location) | Q(vehicle__registration_city__icontains=location)
        )
    ordering = params.get("ordering") or default_ordering
    field = AUCTION_ORDERINGS.get(ordering)
    if field:
        queryset = queryset.order_by(field, "-created_at")
    return queryset


class PublicAuctionMixin:
    permission_classes = [AllowAny]
    serializer_class = PublicAuctionListSerializer

    def base_queryset(self):
        return (
            Auction.objects.select_related("vehicle")
            .prefetch_related("vehicle__images", "result")
            .annotate(participants_count=Count("participants", distinct=True))
        )

    def get_serializer_context(self):
        context = super().get_serializer_context()
        user = getattr(self.request, "user", None)
        if user is not None and user.is_authenticated:
            context["watchlisted_ids"] = {
                str(aid) for aid in WatchlistItem.objects.filter(user=user).values_list("auction_id", flat=True)
            }
        else:
            context["watchlisted_ids"] = set()
        return context


class AuctionLiveListView(PublicAuctionMixin, generics.ListAPIView):
    def get_queryset(self):
        qs = self.base_queryset().filter(status=Auction.Status.LIVE)
        return apply_auction_filters(qs, self.request.query_params, default_ordering="ending_soon")


class AuctionUpcomingListView(PublicAuctionMixin, generics.ListAPIView):
    def get_queryset(self):
        qs = self.base_queryset().filter(status=Auction.Status.UPCOMING, published_at__isnull=False)
        return apply_auction_filters(qs, self.request.query_params, default_ordering="starting_soon")


class AuctionPastListView(PublicAuctionMixin, generics.ListAPIView):
    def get_queryset(self):
        qs = self.base_queryset().filter(status__in=Auction.ENDED_STATUSES)
        state = (self.request.query_params.get("status") or "").upper()
        if state in Auction.ENDED_STATUSES:
            qs = qs.filter(status=state)
        return apply_auction_filters(qs, self.request.query_params, default_ordering="recently_ended")


class AuctionFeaturedListView(PublicAuctionMixin, generics.ListAPIView):
    def get_queryset(self):
        qs = (
            self.base_queryset()
            .filter(status__in=[Auction.Status.LIVE, Auction.Status.UPCOMING], is_featured=True)
            .annotate(
                status_rank=Case(
                    When(status=Auction.Status.LIVE, then=0), default=1, output_field=IntegerField()
                )
            )
            .order_by("status_rank", "effective_end_at")
        )
        return apply_auction_filters(qs, self.request.query_params, default_ordering="ending_soon")


class AuctionDetailView(PublicAuctionMixin, generics.RetrieveAPIView):
    serializer_class = PublicAuctionDetailSerializer

    def get_queryset(self):
        return self.base_queryset().exclude(status=Auction.Status.DRAFT)


class AuctionBidsView(generics.ListAPIView):
    permission_classes = [AllowAny]
    serializer_class = PublicBidSerializer

    def get_queryset(self):
        auction = get_object_or_404(
            Auction.objects.exclude(status=Auction.Status.DRAFT), pk=self.kwargs["pk"]
        )
        return Bid.objects.filter(auction=auction, status=Bid.Status.ACCEPTED).order_by("-created_at", "-amount")


class _NotFound(APIException):
    status_code = 404
    default_detail = "Not found."
    default_code = "NOT_FOUND"


class _EmptySerializer(serializers.Serializer):
    pass


class InternalTickView(APIView):
    """Token-protected lifecycle tick for deployments without Celery Beat.

    An external scheduler (e.g. cron-job.org, every minute) calls this endpoint
    with the `X-Tick-Token` header. It runs the same idempotent recovery scan as
    the Celery Beat task: start due auctions, close overdue auctions and send
    start reminders. Returns 404 when `TICK_TOKEN` is not configured or wrong,
    so the endpoint is invisible unless explicitly enabled.
    """

    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_classes = []
    serializer_class = _EmptySerializer

    def _run(self, request):
        expected = getattr(settings, "TICK_TOKEN", "") or ""
        provided = request.headers.get("X-Tick-Token", "")
        if not expected or not hmac.compare_digest(provided, expected):
            raise _NotFound()
        from apps.auctions.services.lifecycle import process_due_auctions, send_start_reminders

        result = process_due_auctions()
        reminders = send_start_reminders()
        return Response({"ok": True, **result, "reminders": reminders})

    @extend_schema(responses={200: OpenApiTypes.OBJECT})
    def get(self, request):
        return self._run(request)

    @extend_schema(responses={200: OpenApiTypes.OBJECT})
    def post(self, request):
        return self._run(request)


class AuctionFilterOptionsView(APIView):
    permission_classes = [AllowAny]

    @extend_schema(responses={200: OpenApiTypes.OBJECT})
    def get(self, request):
        vehicles = Vehicle.objects.filter(is_archived=False)
        makes = sorted(set(vehicles.exclude(make="").values_list("make", flat=True)))
        models = sorted(set(vehicles.exclude(model="").values_list("model", flat=True)))
        locations = sorted(
            {loc for loc in vehicles.values_list("location", "registration_city") for loc in loc if loc}
        )
        years = sorted(set(vehicles.values_list("year", flat=True)), reverse=True)
        return Response(
            {
                "makes": makes,
                "models": models,
                "locations": locations,
                "years": years,
                "body_types": [{"value": v, "label": l} for v, l in Vehicle.BodyType.choices],
                "fuel_types": [{"value": v, "label": l} for v, l in Vehicle.FuelType.choices],
                "transmissions": [{"value": v, "label": l} for v, l in Vehicle.Transmission.choices],
            }
        )
