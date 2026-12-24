from rest_framework.generics import RetrieveAPIView
from rest_framework.permissions import AllowAny

from apps.vehicles.models import Vehicle
from apps.vehicles.serializers import VehicleDetailSerializer


class VehicleDetailView(RetrieveAPIView):
    permission_classes = [AllowAny]
    serializer_class = VehicleDetailSerializer
    queryset = Vehicle.objects.filter(is_archived=False).prefetch_related("images")
