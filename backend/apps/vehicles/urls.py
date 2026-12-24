from django.urls import path

from apps.vehicles.views import VehicleDetailView

urlpatterns = [
    path("<uuid:pk>/", VehicleDetailView.as_view(), name="vehicle-detail"),
]
