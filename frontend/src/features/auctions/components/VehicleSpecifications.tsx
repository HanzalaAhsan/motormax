import { formatMileage, humanize } from "@/lib/formatters";
import type { VehicleSummary } from "@/types/api";

export function VehicleSpecifications({ vehicle }: { vehicle: VehicleSummary & { engine_capacity?: string } }) {
  const specs: { label: string; value: string }[] = [
    { label: "Make", value: vehicle.make },
    { label: "Model", value: vehicle.model },
    { label: "Variant", value: vehicle.variant || "—" },
    { label: "Year", value: String(vehicle.year) },
    { label: "Mileage", value: formatMileage(vehicle.mileage) },
    { label: "Transmission", value: humanize(vehicle.transmission) },
    { label: "Fuel type", value: humanize(vehicle.fuel_type) },
    { label: "Engine", value: vehicle.engine_capacity || "—" },
    { label: "Body type", value: humanize(vehicle.body_type) },
    { label: "Exterior color", value: vehicle.exterior_color || "—" },
    { label: "Registration city", value: vehicle.registration_city || "—" },
    { label: "Auction location", value: vehicle.location || "—" },
  ];

  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3 lg:grid-cols-4">
      {specs.map((spec) => (
        <div key={spec.label}>
          <dt className="text-[11px] font-medium tracking-wider text-muted uppercase">{spec.label}</dt>
          <dd className="mt-0.5 text-sm font-medium text-ink">{spec.value}</dd>
        </div>
      ))}
    </dl>
  );
}
