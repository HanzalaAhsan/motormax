from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView
from drf_spectacular.utils import OpenApiTypes, extend_schema

from apps.auctions.models import Auction, AuctionParticipant
from apps.auctions.services import events
from apps.auctions.views import AuctionBidsView as PublicAuctionBidsView
from apps.bidding.serializers import PlaceBidSerializer
from apps.bidding.services.place_bid import place_bid
from common.exceptions import DomainError
from common.permissions import IsActiveAuthenticated
from common.utilities import bidder_display_name, iso_z


class AuctionBidsView(PublicAuctionBidsView):
    """GET public-safe bid history; POST places a server-authoritative bid."""

    def get_throttles(self):
        self.throttle_scope = "bid_create" if self.request.method == "POST" else None
        return super().get_throttles()

    def post(self, request, pk=None):
        serializer = PlaceBidSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        idempotency_key = serializer.validated_data.get("idempotency_key") or request.headers.get("Idempotency-Key")
        outcome = place_bid(
            user=request.user,
            auction_id=pk,
            amount=serializer.validated_data["amount"],
            idempotency_key=idempotency_key,
        )
        bid = outcome.bid
        auction = outcome.auction
        body = {
            "bid": {
                "id": str(bid.id),
                "auction_id": str(auction.id),
                "amount": format(bid.amount, "f"),
                "status": bid.status,
                "created_at": iso_z(bid.created_at),
                "display_name": bidder_display_name(bid.bidder_id),
            },
            "auction": events.auction_state_payload(auction),
            "idempotent_replay": outcome.idempotent_replay,
            "extended": outcome.extended,
            "started": outcome.started,
        }
        if outcome.idempotent_replay:
            return Response(body, status=status.HTTP_200_OK)
        return Response(body, status=status.HTTP_201_CREATED)


class JoinAuctionView(APIView):
    permission_classes = [IsActiveAuthenticated]

    @extend_schema(request=None, responses={200: OpenApiTypes.OBJECT})
    def post(self, request, pk):
        auction = get_object_or_404(Auction.objects.exclude(status=Auction.Status.DRAFT), pk=pk)
        if auction.status in Auction.ENDED_STATUSES:
            raise DomainError(
                "This auction has already ended.", code="AUCTION_ENDED", status_code=409
            )
        with transaction.atomic():
            participant, created = AuctionParticipant.objects.get_or_create(auction=auction, user=request.user)
            participant.last_seen_at = timezone.now()
            participant.save(update_fields=["last_seen_at"])
        return Response(
            {
                "joined": True,
                "created": created,
                "auction_id": str(auction.id),
                "user_id": str(request.user.id),
                "joined_at": iso_z(participant.joined_at),
            },
            status=status.HTTP_200_OK,
        )
