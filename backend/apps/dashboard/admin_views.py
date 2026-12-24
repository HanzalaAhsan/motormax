"""Administrator-only API endpoints. All are permission-checked and audited."""
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Count, Max
from django.db.models.functions import TruncDate
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import generics, status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.serializers import suspend_user, reactivate_user
from apps.accounts.serializers import UserSerializer
from apps.audit.models import AuditLog
from apps.audit.serializers import AuditLogSerializer
from apps.audit.services.logging import log_action
from apps.auctions.models import Auction, AuctionResult
from apps.auctions.serializers import (
    AdminAuctionSerializer,
    AdminAuctionWriteSerializer,
    AdminBidSerializer,
)
from apps.auctions.services.lifecycle import cancel_auction, close_auction, publish_auction, start_auction
from apps.bidding.models import Bid
from apps.dashboard.admin_serializers import (
    AdminCancelAuctionSerializer,
    AdminCloseAuctionSerializer,
    AdminUserSerializer,
    AdminUserStatusSerializer,
)
from apps.notifications.models import Notification
from apps.vehicles.models import Vehicle, VehicleImage
from apps.vehicles.serializers import VehicleDetailSerializer, VehicleImageSerializer, VehicleWriteSerializer
from apps.vehicles.services.images import (
    add_vehicle_image,
    archive_vehicle,
    delete_vehicle_image,
    reorder_images,
    set_primary_image,
)
from common.exceptions import DomainError
from common.permissions import AdminModelPermission
from drf_spectacular.utils import OpenApiTypes, extend_schema

User = get_user_model()


class AdminVehicleViewSet(viewsets.ModelViewSet):
    permission_classes = [AdminModelPermission]
    http_method_names = ["get", "post", "patch", "put", "delete", "head", "options"]

    def get_required_perms(self):
        action_name = self.action
        method = self.request.method.lower()
        if action_name in ("list", "retrieve"):
            return ["vehicles.view_vehicle"]
        if action_name == "create":
            return ["vehicles.add_vehicle"]
        if action_name in ("update", "partial_update"):
            return ["vehicles.change_vehicle"]
        if action_name == "destroy":
            return ["vehicles.delete_vehicle"]
        if action_name == "images":
            return ["vehicles.add_vehicleimage"]
        if action_name == "image_detail":
            if method == "delete":
                return ["vehicles.delete_vehicleimage"]
            return ["vehicles.change_vehicleimage"]
        if action_name == "reorder":
            return ["vehicles.change_vehicleimage"]
        return ["vehicles.view_vehicle"]

    def get_queryset(self):
        qs = Vehicle.objects.prefetch_related("images").select_related("created_by").order_by("-created_at")
        params = self.request.query_params
        q = (params.get("q") or params.get("search") or "").strip()
        if q:
            from django.db.models import Q

            qs = qs.filter(
                Q(make__icontains=q)
                | Q(model__icontains=q)
                | Q(variant__icontains=q)
                | Q(registration_city__icontains=q)
                | Q(location__icontains=q)
            )
        archived = params.get("archived")
        if archived is not None:
            qs = qs.filter(is_archived=archived.lower() in ("1", "true", "yes"))
        return qs

    def get_serializer_class(self):
        if self.action in ("create", "update", "partial_update"):
            return VehicleWriteSerializer
        return VehicleDetailSerializer

    def create(self, request, *args, **kwargs):
        serializer = VehicleWriteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            vehicle = serializer.save(created_by=request.user)
            log_action(
                actor=request.user,
                action="VEHICLE_CREATED",
                entity_type="Vehicle",
                entity_id=vehicle.id,
                after={
                    "make": vehicle.make,
                    "model": vehicle.model,
                    "year": vehicle.year,
                    "variant": vehicle.variant,
                },
            )
        return Response(VehicleDetailSerializer(vehicle, context={"request": request}).data, status=201)

    def partial_update(self, request, *args, **kwargs):
        return self._update(request, partial=True)

    def update(self, request, *args, **kwargs):
        return self._update(request, partial=False)

    def _update(self, request, partial):
        vehicle = self.get_object()
        if vehicle.is_archived:
            raise DomainError("Archived vehicles cannot be edited.", code="VEHICLE_ARCHIVED", status_code=409)
        before = {
            "make": vehicle.make,
            "model": vehicle.model,
            "variant": vehicle.variant,
            "year": vehicle.year,
            "mileage": vehicle.mileage,
            "description": vehicle.description,
            "condition_notes": vehicle.condition_notes,
        }
        serializer = VehicleWriteSerializer(vehicle, data=request.data, partial=partial)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            vehicle = serializer.save()
            log_action(
                actor=request.user,
                action="VEHICLE_UPDATED",
                entity_type="Vehicle",
                entity_id=vehicle.id,
                before=before,
                after={
                    "make": vehicle.make,
                    "model": vehicle.model,
                    "variant": vehicle.variant,
                    "year": vehicle.year,
                    "mileage": vehicle.mileage,
                    "description": vehicle.description,
                    "condition_notes": vehicle.condition_notes,
                },
            )
        return Response(VehicleDetailSerializer(vehicle, context={"request": request}).data)

    def destroy(self, request, *args, **kwargs):
        vehicle = self.get_object()
        archive_vehicle(vehicle, actor=request.user)
        return Response(
            {
                "id": str(vehicle.id),
                "is_archived": True,
                "message": "Vehicle archived.",
            },
            status=status.HTTP_200_OK,
        )

    @action(detail=True, methods=["post"], url_path="images")
    def images(self, request, pk=None):
        vehicle = self.get_object()
        files = request.FILES.getlist("images") or request.FILES.getlist("image")
        if not files and "image" in request.FILES:
            files = [request.FILES["image"]]
        if not files:
            raise DomainError("Upload at least one image using the 'images' field.", code="IMAGE_REQUIRED", status_code=400)
        alt_text = request.data.get("alt_text", "")
        created = []
        with transaction.atomic():
            for uploaded in files:
                created.append(add_vehicle_image(vehicle, uploaded, alt_text=alt_text))
            log_action(
                actor=request.user,
                action="VEHICLE_IMAGES_UPLOADED",
                entity_type="Vehicle",
                entity_id=vehicle.id,
                after={"count": len(created), "image_ids": [str(i.id) for i in created]},
            )
        vehicle = Vehicle.objects.prefetch_related("images").get(pk=vehicle.pk)
        return Response(
            {
                "uploaded": len(created),
                "images": VehicleImageSerializer(vehicle.images.all(), many=True, context={"request": request}).data,
                "vehicle": VehicleDetailSerializer(vehicle, context={"request": request}).data,
            },
            status=status.HTTP_201_CREATED,
        )

    @action(detail=True, methods=["delete", "patch"], url_path=r"images/(?P<image_id>[0-9a-fA-F-]{36})")
    def image_detail(self, request, pk=None, image_id=None):
        vehicle = self.get_object()
        if request.method == "DELETE":
            with transaction.atomic():
                delete_vehicle_image(vehicle, image_id)
                log_action(
                    actor=request.user,
                    action="VEHICLE_IMAGE_DELETED",
                    entity_type="Vehicle",
                    entity_id=vehicle.id,
                    after={"image_id": str(image_id)},
                )
            return Response(status=status.HTTP_204_NO_CONTENT)
        image = get_object_or_404(VehicleImage, pk=image_id, vehicle=vehicle)
        changed = {}
        with transaction.atomic():
            if "alt_text" in request.data:
                image.alt_text = str(request.data.get("alt_text", ""))[:200]
                image.save(update_fields=["alt_text"])
                changed["alt_text"] = image.alt_text
            if "sort_order" in request.data:
                try:
                    image.sort_order = max(0, int(request.data["sort_order"]))
                except (TypeError, ValueError):
                    raise DomainError("sort_order must be an integer.", code="VALIDATION_ERROR", status_code=400)
                image.save(update_fields=["sort_order"])
                changed["sort_order"] = image.sort_order
            if str(request.data.get("is_primary", "")).lower() in ("1", "true", "yes"):
                image = set_primary_image(vehicle, image.pk)
                changed["is_primary"] = True
            if changed:
                log_action(
                    actor=request.user,
                    action="VEHICLE_IMAGE_UPDATED",
                    entity_type="Vehicle",
                    entity_id=vehicle.id,
                    after={"image_id": str(image.id), **changed},
                )
        return Response(VehicleImageSerializer(image, context={"request": request}).data)

    @action(detail=True, methods=["post"], url_path="images/reorder")
    def reorder(self, request, pk=None):
        vehicle = self.get_object()
        image_ids = request.data.get("image_ids")
        if not isinstance(image_ids, list) or not image_ids:
            raise DomainError("image_ids must be a non-empty list.", code="VALIDATION_ERROR", status_code=400)
        with transaction.atomic():
            images = reorder_images(vehicle, image_ids)
            log_action(
                actor=request.user,
                action="VEHICLE_IMAGES_REORDERED",
                entity_type="Vehicle",
                entity_id=vehicle.id,
                after={"image_ids": [str(i.id) for i in images]},
            )
        return Response(
            {"images": VehicleImageSerializer(images, many=True, context={"request": request}).data}
        )


class AdminAuctionViewSet(viewsets.GenericViewSet):
    permission_classes = [AdminModelPermission]
    serializer_class = AdminAuctionSerializer

    def get_serializer_class(self):
        if self.action in ("create", "partial_update"):
            return AdminAuctionWriteSerializer
        if self.action == "bids":
            return AdminBidSerializer
        return AdminAuctionSerializer

    def get_required_perms(self):
        action_name = self.action
        if action_name in ("list", "retrieve", "bids"):
            return ["auctions.view_auction"]
        if action_name == "create":
            return ["auctions.add_auction"]
        if action_name == "partial_update":
            return ["auctions.change_auction"]
        if action_name in ("publish", "start", "cancel", "close"):
            return ["auctions.change_auction"]
        return ["auctions.view_auction"]

    def get_queryset(self):
        qs = (
            Auction.objects.select_related("vehicle", "created_by", "result")
            .prefetch_related("vehicle__images")
            .annotate(last_bid_at=Max("bids__created_at"))
            .order_by("-created_at")
        )
        params = self.request.query_params
        state = (params.get("status") or "").upper()
        if state in Auction.Status.values:
            qs = qs.filter(status=state)
        q = (params.get("q") or params.get("search") or "").strip()
        if q:
            from django.db.models import Q

            qs = qs.filter(
                Q(title__icontains=q) | Q(vehicle__make__icontains=q) | Q(vehicle__model__icontains=q)
            )
        return qs

    def list(self, request):
        queryset = self.filter_queryset(self.get_queryset())
        page = self.paginate_queryset(queryset)
        items = page if page is not None else list(queryset)
        serializer = AdminAuctionSerializer(items, many=True, context={"request": request})
        if page is not None:
            return self.get_paginated_response(serializer.data)
        return Response(serializer.data)

    @extend_schema(request=AdminAuctionWriteSerializer, responses={201: AdminAuctionSerializer})
    def create(self, request):
        serializer = AdminAuctionWriteSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        auction = serializer.save()
        auction = self.get_queryset().get(pk=auction.pk)
        return Response(AdminAuctionSerializer(auction, context={"request": request}).data, status=201)

    def retrieve(self, request, pk=None):
        auction = self.get_object()
        return Response(AdminAuctionSerializer(auction, context={"request": request}).data)

    @extend_schema(request=AdminAuctionWriteSerializer, responses=AdminAuctionSerializer)
    def partial_update(self, request, pk=None):
        auction = self.get_object()
        serializer = AdminAuctionWriteSerializer(
            auction, data=request.data, partial=True, context={"request": request}
        )
        serializer.is_valid(raise_exception=True)
        serializer.save()
        auction = self.get_queryset().get(pk=auction.pk)
        return Response(AdminAuctionSerializer(auction, context={"request": request}).data)

    @extend_schema(request=None, responses=AdminAuctionSerializer)
    @action(detail=True, methods=["post"])
    def publish(self, request, pk=None):
        auction = publish_auction(self.get_object().pk, actor=request.user)
        auction = self.get_queryset().get(pk=auction.pk)
        return Response(AdminAuctionSerializer(auction, context={"request": request}).data)

    @extend_schema(request=None, responses=AdminAuctionSerializer)
    @action(detail=True, methods=["post"])
    def start(self, request, pk=None):
        auction = self.get_object()
        started = start_auction(auction.pk)
        if not started:
            raise DomainError(
                "This auction cannot be started now. It must be UPCOMING and at or after its scheduled start time.",
                code="AUCTION_NOT_STARTABLE",
                status_code=409,
            )
        auction = self.get_queryset().get(pk=auction.pk)
        return Response(AdminAuctionSerializer(auction, context={"request": request}).data)

    @extend_schema(request=AdminCancelAuctionSerializer, responses=AdminAuctionSerializer)
    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        serializer = AdminCancelAuctionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        auction = cancel_auction(
            self.get_object().pk, actor=request.user, reason=serializer.validated_data["reason"]
        )
        auction = self.get_queryset().get(pk=auction.pk)
        return Response(AdminAuctionSerializer(auction, context={"request": request}).data)

    @extend_schema(request=AdminCloseAuctionSerializer, responses=AdminAuctionSerializer)
    @action(detail=True, methods=["post"])
    def close(self, request, pk=None):
        serializer = AdminCloseAuctionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        auction = self.get_object()
        auction, created = close_auction(
            auction.pk, actor=request.user, reason=serializer.validated_data["reason"], force=True
        )
        auction = self.get_queryset().get(pk=auction.pk)
        data = AdminAuctionSerializer(auction, context={"request": request}).data
        data["closed_now"] = created
        return Response(data)

    @action(detail=True, methods=["get"])
    def bids(self, request, pk=None):
        auction = self.get_object()
        queryset = Bid.objects.filter(auction=auction).select_related("bidder").order_by("-created_at", "-amount")
        page = self.paginate_queryset(queryset)
        items = page if page is not None else list(queryset)
        serializer = AdminBidSerializer(items, many=True)
        if page is not None:
            return self.get_paginated_response(serializer.data)
        return Response(serializer.data)


class AdminUserListView(generics.ListAPIView):
    permission_classes = [AdminModelPermission]
    serializer_class = AdminUserSerializer
    required_perms = ["accounts.view_user"]

    def get_queryset(self):
        qs = (
            User.objects.annotate(
                bids_count_annotated=Count("bids", distinct=True),
                won_count_annotated=Count(
                    "won_auctions",
                    filter=models_won_filter(),
                    distinct=True,
                ),
            )
            .order_by("-date_joined")
        )
        params = self.request.query_params
        q = (params.get("q") or params.get("search") or "").strip()
        if q:
            from django.db.models import Q

            qs = qs.filter(Q(email__icontains=q) | Q(full_name__icontains=q) | Q(phone_number__icontains=q))
        state = (params.get("status") or "").lower()
        if state == "active":
            qs = qs.filter(is_active=True)
        elif state == "suspended":
            qs = qs.filter(is_active=False)
        elif state == "unverified":
            qs = qs.filter(is_email_verified=False)
        elif state == "staff":
            qs = qs.filter(is_staff=True)
        return qs


def models_won_filter():
    from django.db.models import Q

    return Q(won_auctions__result_status=AuctionResult.ResultStatus.SOLD)


class AdminUserDetailView(generics.RetrieveAPIView):
    permission_classes = [AdminModelPermission]
    serializer_class = AdminUserSerializer
    required_perms = ["accounts.view_user"]
    queryset = User.objects.all()


class AdminUserStatusView(APIView):
    permission_classes = [AdminModelPermission]
    required_perms = ["accounts.change_user"]

    @extend_schema(request=AdminUserStatusSerializer, responses=AdminUserSerializer)
    def patch(self, request, pk):
        target = get_object_or_404(User, pk=pk)
        serializer = AdminUserStatusSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        if target.pk == request.user.pk:
            raise DomainError(
                "You cannot change the status of your own account.", code="SELF_MODIFICATION_FORBIDDEN", status_code=400
            )
        if target.is_superuser and not request.user.is_superuser:
            raise DomainError(
                "Only a superuser can modify another superuser.", code="PERMISSION_DENIED", status_code=403
            )
        action_name = serializer.validated_data["action"]
        reason = serializer.validated_data.get("reason", "").strip()
        before = {"is_active": target.is_active, "suspended_at": target.suspended_at}
        with transaction.atomic():
            if action_name == "suspend":
                suspend_user(target, reason=reason, actor=request.user)
                audit_action = "USER_SUSPENDED"
            else:
                reactivate_user(target, actor=request.user)
                audit_action = "USER_REACTIVATED"
            log_action(
                actor=request.user,
                action=audit_action,
                entity_type="User",
                entity_id=target.id,
                reason=reason,
                before=before,
                after={"is_active": target.is_active, "suspended_at": target.suspended_at},
            )
        target = User.objects.annotate(
            bids_count_annotated=Count("bids", distinct=True),
            won_count_annotated=Count("won_auctions", filter=models_won_filter(), distinct=True),
        ).get(pk=target.pk)
        return Response(AdminUserSerializer(target).data)


class AdminDashboardView(APIView):
    permission_classes = [AdminModelPermission]
    required_perms = ["auctions.view_auction"]

    @extend_schema(responses={200: OpenApiTypes.OBJECT})
    def get(self, request):
        now = timezone.now()
        start_day = (now - timedelta(days=13)).date()
        status_counts = {row["status"]: row["count"] for row in Auction.objects.values("status").annotate(count=Count("id"))}
        auctions_by_status = [
            {"status": value, "label": label, "count": status_counts.get(value, 0)}
            for value, label in Auction.Status.choices
        ]

        auction_rows = (
            Auction.objects.filter(created_at__date__gte=start_day)
            .annotate(day=TruncDate("created_at"))
            .values("day")
            .annotate(count=Count("id"))
            .order_by("day")
        )
        auctions_map = {row["day"].isoformat(): row["count"] for row in auction_rows}
        bid_rows = (
            Bid.objects.filter(created_at__date__gte=start_day)
            .annotate(day=TruncDate("created_at"))
            .values("day")
            .annotate(count=Count("id"))
            .order_by("day")
        )
        bids_map = {row["day"].isoformat(): row["count"] for row in bid_rows}
        days = [(start_day + timedelta(days=i)).isoformat() for i in range(14)]
        auctions_over_time = [{"date": d, "count": auctions_map.get(d, 0)} for d in days]
        bids_over_time = [{"date": d, "count": bids_map.get(d, 0)} for d in days]

        categories = list(
            Bid.objects.values("auction__vehicle__body_type")
            .annotate(count=Count("id"))
            .order_by("-count")[:8]
        )
        body_labels = dict(
            (value, label) for value, label in Auction._meta.get_field("status").choices
        )
        vehicle_labels = {}
        from apps.vehicles.models import Vehicle

        vehicle_labels = dict(Vehicle.BodyType.choices)
        top_categories = [
            {
                "category": row["auction__vehicle__body_type"],
                "label": vehicle_labels.get(row["auction__vehicle__body_type"], row["auction__vehicle__body_type"]),
                "count": row["count"],
            }
            for row in categories
        ]

        recent_logs = AuditLog.objects.select_related("actor").order_by("-created_at")[:10]
        bidder_count = User.objects.filter(is_staff=False).count()
        verified_bidders = User.objects.filter(is_staff=False, is_email_verified=True).count()
        return Response(
            {
                "metrics": {
                    "total_auctions": Auction.objects.count(),
                    "live_auctions": status_counts.get("LIVE", 0),
                    "upcoming_auctions": status_counts.get("UPCOMING", 0),
                    "draft_auctions": status_counts.get("DRAFT", 0),
                    "completed_auctions": status_counts.get("COMPLETED", 0),
                    "cancelled_auctions": status_counts.get("CANCELLED", 0),
                    "unsold_auctions": status_counts.get("UNSOLD", 0),
                    "registered_bidders": bidder_count,
                    "verified_bidders": verified_bidders,
                    "total_accepted_bids": Bid.objects.count(),
                    "total_vehicles": Vehicle.objects.filter(is_archived=False).count(),
                },
                "auctions_created_over_time": auctions_over_time,
                "bid_activity_over_time": bids_over_time,
                "auctions_by_status": auctions_by_status,
                "top_categories": top_categories,
                "recent_activity": AuditLogSerializer(recent_logs, many=True).data,
                "server_time": now.isoformat().replace("+00:00", "Z"),
            }
        )


class AdminAuditLogListView(generics.ListAPIView):
    permission_classes = [AdminModelPermission]
    serializer_class = AuditLogSerializer
    required_perms = ["audit.view_auditlog"]

    def get_queryset(self):
        qs = AuditLog.objects.select_related("actor").order_by("-created_at")
        params = self.request.query_params
        action_name = (params.get("action") or "").strip()
        if action_name:
            qs = qs.filter(action__icontains=action_name)
        entity_type = (params.get("entity_type") or "").strip()
        if entity_type:
            qs = qs.filter(entity_type__iexact=entity_type)
        entity_id = (params.get("entity_id") or "").strip()
        if entity_id:
            qs = qs.filter(entity_id=entity_id)
        actor = (params.get("actor") or "").strip()
        if actor:
            from django.db.models import Q

            qs = qs.filter(Q(actor__email__icontains=actor) | Q(actor__full_name__icontains=actor))
        date_from = params.get("date_from")
        if date_from:
            qs = qs.filter(created_at__date__gte=date_from)
        date_to = params.get("date_to")
        if date_to:
            qs = qs.filter(created_at__date__lte=date_to)
        return qs


class AdminBidMonitorView(generics.ListAPIView):
    """Flat, platform-wide accepted bid feed for auction monitoring."""

    permission_classes = [AdminModelPermission]
    serializer_class = AdminBidSerializer
    required_perms = ["bidding.view_bid"]

    def get_queryset(self):
        qs = Bid.objects.select_related("bidder", "auction", "auction__vehicle").order_by("-created_at")
        auction_id = self.request.query_params.get("auction")
        if auction_id:
            qs = qs.filter(auction_id=auction_id)
        return qs


# Silence unused import warning for UserSerializer / Notification used in schema generation.
_ = (UserSerializer, Notification)
