import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { Archive, Car, ImagePlus, Pencil, Plus, Search, Star, Trash2, Upload, ArrowUp, ArrowDown } from "lucide-react";

import { Alert } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog, Dialog } from "@/components/ui/Dialog";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Field, Input, Select, Textarea } from "@/components/ui/Field";
import { Pagination } from "@/components/ui/Pagination";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { adminApi } from "@/features/admin/api";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { errorMessage, isApiError } from "@/lib/api";
import { formatDateTime, formatMileage, humanize } from "@/lib/formatters";
import type { VehicleDetail, VehiclePayload } from "@/types/api";

const vehicleSchema = z.object({
  make: z.string().trim().min(1, "Make is required").max(80),
  model: z.string().trim().min(1, "Model is required").max(80),
  variant: z.string().max(120).optional(),
  year: z.string().regex(/^(19|20)\d{2}$/, "Enter a valid 4-digit year"),
  mileage: z.string().regex(/^\d+$/, "Enter mileage as a whole number"),
  transmission: z.string().min(1),
  fuel_type: z.string().min(1),
  body_type: z.string().min(1),
  engine_capacity: z.string().max(40).optional(),
  exterior_color: z.string().max(60).optional(),
  registration_city: z.string().max(80).optional(),
  location: z.string().max(120).optional(),
  description: z.string().optional(),
  condition_notes: z.string().optional(),
});
type VehicleFormValues = z.infer<typeof vehicleSchema>;

const EMPTY_VEHICLE_FORM: VehicleFormValues = {
  make: "",
  model: "",
  variant: "",
  year: String(new Date().getFullYear()),
  mileage: "0",
  transmission: "automatic",
  fuel_type: "petrol",
  body_type: "sedan",
  engine_capacity: "",
  exterior_color: "",
  registration_city: "",
  location: "",
  description: "",
  condition_notes: "",
};

const TRANSMISSIONS = ["automatic", "manual", "cvt", "dct", "other"];
const FUEL_TYPES = ["petrol", "diesel", "hybrid", "electric", "cng", "lpg", "other"];
const BODY_TYPES = ["sedan", "suv", "hatchback", "crossover", "coupe", "pickup", "van", "other"];

function toFormValues(vehicle: VehicleDetail | null): VehicleFormValues {
  if (!vehicle) return EMPTY_VEHICLE_FORM;
  return {
    make: vehicle.make,
    model: vehicle.model,
    variant: vehicle.variant ?? "",
    year: String(vehicle.year),
    mileage: String(vehicle.mileage),
    transmission: vehicle.transmission,
    fuel_type: vehicle.fuel_type,
    body_type: vehicle.body_type,
    engine_capacity: vehicle.engine_capacity ?? "",
    exterior_color: vehicle.exterior_color ?? "",
    registration_city: vehicle.registration_city ?? "",
    location: vehicle.location ?? "",
    description: vehicle.description ?? "",
    condition_notes: vehicle.condition_notes ?? "",
  };
}

function VehicleFormDialog({
  open,
  vehicle,
  onClose,
}: {
  open: boolean;
  vehicle: VehicleDetail | null;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<VehicleFormValues>({ resolver: zodResolver(vehicleSchema), defaultValues: EMPTY_VEHICLE_FORM });

  useEffect(() => {
    if (open) {
      reset(toFormValues(vehicle));
      setFormError(null);
    }
  }, [open, vehicle, reset]);

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    const payload: VehiclePayload = {
      make: values.make,
      model: values.model,
      variant: values.variant?.trim() ?? "",
      year: Number(values.year),
      mileage: Number(values.mileage),
      transmission: values.transmission,
      fuel_type: values.fuel_type,
      body_type: values.body_type,
      engine_capacity: values.engine_capacity?.trim() ?? "",
      exterior_color: values.exterior_color?.trim() ?? "",
      registration_city: values.registration_city?.trim() ?? "",
      location: values.location?.trim() ?? "",
      description: values.description?.trim() ?? "",
      condition_notes: values.condition_notes?.trim() ?? "",
    };
    try {
      if (vehicle) await adminApi.updateVehicle(vehicle.id, payload);
      else await adminApi.createVehicle(payload);
      await queryClient.invalidateQueries({ queryKey: ["admin", "vehicles"] });
      await queryClient.invalidateQueries({ queryKey: ["admin", "dashboard"] });
      onClose();
    } catch (error) {
      if (isApiError(error)) {
        const first = Object.values(error.details).flat()[0];
        setFormError(typeof first === "string" ? first : error.message);
      } else {
        setFormError(errorMessage(error));
      }
    }
  });

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={vehicle ? "Edit vehicle" : "New vehicle"}
      description="Vehicle records can be attached to multiple auction drafts. Required fields are marked."
      size="lg"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button onClick={onSubmit} loading={isSubmitting}>
            {vehicle ? "Save changes" : "Create vehicle"}
          </Button>
        </>
      }
    >
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        {formError ? <Alert tone="danger">{formError}</Alert> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Make" htmlFor="v-make" error={errors.make?.message} required>
            <Input id="v-make" {...register("make")} placeholder="Toyota" />
          </Field>
          <Field label="Model" htmlFor="v-model" error={errors.model?.message} required>
            <Input id="v-model" {...register("model")} placeholder="Corolla" />
          </Field>
          <Field label="Variant" htmlFor="v-variant" error={errors.variant?.message}>
            <Input id="v-variant" {...register("variant")} placeholder="Altis Grande 1.8" />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Year" htmlFor="v-year" error={errors.year?.message} required>
              <Input id="v-year" inputMode="numeric" {...register("year")} />
            </Field>
            <Field label="Mileage (km)" htmlFor="v-mileage" error={errors.mileage?.message} required>
              <Input id="v-mileage" inputMode="numeric" {...register("mileage")} />
            </Field>
          </div>
          <Field label="Body type" htmlFor="v-body" error={errors.body_type?.message}>
            <Select id="v-body" {...register("body_type")}>
              {BODY_TYPES.map((item) => (
                <option key={item} value={item}>{humanize(item)}</option>
              ))}
            </Select>
          </Field>
          <Field label="Transmission" htmlFor="v-transmission" error={errors.transmission?.message}>
            <Select id="v-transmission" {...register("transmission")}>
              {TRANSMISSIONS.map((item) => (
                <option key={item} value={item}>{humanize(item)}</option>
              ))}
            </Select>
          </Field>
          <Field label="Fuel type" htmlFor="v-fuel" error={errors.fuel_type?.message}>
            <Select id="v-fuel" {...register("fuel_type")}>
              {FUEL_TYPES.map((item) => (
                <option key={item} value={item}>{humanize(item)}</option>
              ))}
            </Select>
          </Field>
          <Field label="Engine capacity" htmlFor="v-engine" error={errors.engine_capacity?.message}>
            <Input id="v-engine" {...register("engine_capacity")} placeholder="1800 cc" />
          </Field>
          <Field label="Exterior color" htmlFor="v-color" error={errors.exterior_color?.message}>
            <Input id="v-color" {...register("exterior_color")} placeholder="Attitude Black" />
          </Field>
          <Field label="Registration city" htmlFor="v-regcity" error={errors.registration_city?.message}>
            <Input id="v-regcity" {...register("registration_city")} placeholder="Lahore" />
          </Field>
          <Field label="Auction location" htmlFor="v-location" error={errors.location?.message}>
            <Input id="v-location" {...register("location")} placeholder="Lahore" />
          </Field>
        </div>
        <Field label="Description" htmlFor="v-description" error={errors.description?.message}>
          <Textarea id="v-description" rows={3} {...register("description")} placeholder="Ownership history, service records, key features…" />
        </Field>
        <Field label="Condition notes" htmlFor="v-condition" error={errors.condition_notes?.message}>
          <Textarea id="v-condition" rows={2} {...register("condition_notes")} placeholder="Disclose any imperfections honestly." />
        </Field>
      </form>
    </Dialog>
  );
}

function ImageManagerDialog({
  vehicle,
  onClose,
}: {
  vehicle: VehicleDetail | null;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["admin", "vehicles"] });

  const uploadMutation = useMutation({
    mutationFn: async () => {
      if (!vehicle || files.length === 0) throw new Error("Choose at least one image (JPEG, PNG or WebP, up to 5 MB).");
      return adminApi.uploadVehicleImages(vehicle.id, files);
    },
    onSuccess: async () => {
      setFiles([]);
      if (fileInputRef.current) fileInputRef.current.value = "";
      setError(null);
      await refresh();
    },
    onError: (err) => setError(errorMessage(err)),
  });

  const deleteMutation = useMutation({
    mutationFn: (imageId: string) => adminApi.deleteVehicleImage(vehicle!.id, imageId),
    onSuccess: async () => {
      setError(null);
      await refresh();
    },
    onError: (err) => setError(errorMessage(err)),
  });

  const primaryMutation = useMutation({
    mutationFn: (imageId: string) => adminApi.updateVehicleImage(vehicle!.id, imageId, { is_primary: true }),
    onSuccess: async () => {
      setError(null);
      await refresh();
    },
    onError: (err) => setError(errorMessage(err)),
  });

  const reorderMutation = useMutation({
    mutationFn: (imageIds: string[]) => adminApi.reorderVehicleImages(vehicle!.id, imageIds),
    onSuccess: async () => {
      setError(null);
      await refresh();
    },
    onError: (err) => setError(errorMessage(err)),
  });

  if (!vehicle) return null;
  const images = vehicle.images;
  const move = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= images.length) return;
    const ids = images.map((image) => image.id);
    [ids[index], ids[target]] = [ids[target], ids[index]];
    reorderMutation.mutate(ids);
  };
  const busy = uploadMutation.isPending || deleteMutation.isPending || primaryMutation.isPending || reorderMutation.isPending;

  return (
    <Dialog
      open={Boolean(vehicle)}
      onClose={onClose}
      title={`Images · ${vehicle.title}`}
      description="Upload multiple images, choose a primary image and reorder the gallery. Filenames are sanitised and stored under random names."
      size="xl"
      footer={<Button variant="outline" onClick={onClose}>Done</Button>}
    >
      <div className="space-y-5">
        {error ? <Alert tone="danger">{error}</Alert> : null}
        {vehicle.is_archived ? <Alert tone="warning">Archived vehicles cannot receive new images.</Alert> : null}
        <div className="rounded-xl border border-dashed border-border p-4">
          <label htmlFor="vehicle-image-files" className="text-sm font-semibold text-ink">
            Upload images
          </label>
          <p className="mt-0.5 text-xs text-muted">JPEG, PNG or WebP · up to 5 MB each · max 9000×9000 px</p>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
            <input
              ref={fileInputRef}
              id="vehicle-image-files"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              onChange={(event) => setFiles(Array.from(event.target.files ?? []))}
              className="block w-full text-sm text-muted file:mr-3 file:rounded-lg file:border-0 file:bg-surface-elevated file:px-3 file:py-2 file:text-sm file:font-semibold file:text-ink"
            />
            <Button onClick={() => uploadMutation.mutate()} loading={uploadMutation.isPending} disabled={files.length === 0 || vehicle.is_archived}>
              <Upload className="h-4 w-4" aria-hidden="true" /> Upload {files.length > 0 ? `(${files.length})` : ""}
            </Button>
          </div>
        </div>

        {images.length === 0 ? (
          <EmptyState icon={<ImagePlus className="h-5 w-5" />} title="No images yet" description="Upload the first image — it automatically becomes the primary image." />
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2">
            {images.map((image, index) => (
              <li key={image.id} className="overflow-hidden rounded-xl border border-border bg-black/25">
                <div className="relative aspect-[16/10] bg-black/40">
                  <img src={image.url} alt={image.alt_text} className="h-full w-full object-cover" />
                  {image.is_primary ? (
                    <span className="absolute top-2 left-2 inline-flex items-center gap-1 rounded-full bg-primary px-2 py-0.5 text-[10px] font-bold tracking-wide text-[#04130d] uppercase">
                      <Star className="h-3 w-3" aria-hidden="true" /> Primary
                    </span>
                  ) : null}
                  <span className="absolute top-2 right-2 rounded-full bg-black/70 px-2 py-0.5 text-[10px] font-semibold text-white">
                    #{index + 1}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 p-2.5">
                  {!image.is_primary ? (
                    <Button size="sm" variant="secondary" onClick={() => primaryMutation.mutate(image.id)} disabled={busy}>
                      <Star className="h-3.5 w-3.5" aria-hidden="true" /> Primary
                    </Button>
                  ) : null}
                  <Button size="sm" variant="outline" onClick={() => move(index, -1)} disabled={busy || index === 0} aria-label="Move image earlier">
                    <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => move(index, 1)} disabled={busy || index === images.length - 1} aria-label="Move image later">
                    <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                  <Button size="sm" variant="ghost" className="ml-auto text-danger hover:bg-danger/10 hover:text-danger" onClick={() => deleteMutation.mutate(image.id)} disabled={busy}>
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" /> Delete
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Dialog>
  );
}

export function AdminVehiclesPage() {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [archivedFilter, setArchivedFilter] = useState<"active" | "archived" | "all">("active");
  const debouncedSearch = useDebouncedValue(search, 350);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<VehicleDetail | null>(null);
  const [imageVehicleId, setImageVehicleId] = useState<string | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<VehicleDetail | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ["admin", "vehicles", page, debouncedSearch, archivedFilter],
    queryFn: () =>
      adminApi.listVehicles({
        page,
        page_size: 10,
        q: debouncedSearch || undefined,
        archived: archivedFilter === "all" ? undefined : archivedFilter === "archived",
      }),
  });
  const data = query.data;
  const imageVehicle = data?.results.find((vehicle) => vehicle.id === imageVehicleId) ?? null;

  const archiveMutation = useMutation({
    mutationFn: (vehicle: VehicleDetail) => adminApi.archiveVehicle(vehicle.id),
    onSuccess: async () => {
      setArchiveTarget(null);
      setActionError(null);
      await queryClient.invalidateQueries({ queryKey: ["admin", "vehicles"] });
      await queryClient.invalidateQueries({ queryKey: ["admin", "dashboard"] });
    },
    onError: (error) => {
      setArchiveTarget(null);
      setActionError(errorMessage(error));
    },
  });

  const columns: Column<VehicleDetail>[] = [
    {
      key: "vehicle",
      header: "Vehicle",
      render: (vehicle) => (
        <div className="flex items-center gap-3">
          <div className="h-12 w-16 shrink-0 overflow-hidden rounded-lg bg-black/40">
            {vehicle.primary_image ? <img src={vehicle.primary_image} alt={vehicle.title} className="h-full w-full object-cover" loading="lazy" /> : null}
          </div>
          <div className="min-w-0">
            <p className="max-w-56 truncate font-semibold text-ink">{vehicle.title}</p>
            <p className="text-xs text-muted">
              {vehicle.images.length} {vehicle.images.length === 1 ? "image" : "images"} · {vehicle.location || vehicle.registration_city || "—"}
            </p>
          </div>
        </div>
      ),
    },
    { key: "mileage", header: "Mileage", render: (vehicle) => <span className="tabular-nums">{formatMileage(vehicle.mileage)}</span> },
    {
      key: "specs",
      header: "Body / fuel",
      render: (vehicle) => (
        <span className="text-muted">
          {humanize(vehicle.body_type)} · {humanize(vehicle.fuel_type)}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (vehicle) => (
        <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold uppercase ${vehicle.is_archived ? "border-border text-muted" : "border-success/40 bg-success/10 text-success"}`}>
          {vehicle.is_archived ? "Archived" : "Active"}
        </span>
      ),
    },
    { key: "created", header: "Created", render: (vehicle) => <span className="text-xs text-muted">{formatDateTime(vehicle.created_at)}</span> },
    {
      key: "actions",
      header: "Actions",
      render: (vehicle) => (
        <div className="flex flex-wrap gap-1.5">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setEditing(vehicle);
              setFormOpen(true);
            }}
            disabled={vehicle.is_archived}
          >
            <Pencil className="h-3.5 w-3.5" aria-hidden="true" /> Edit
          </Button>
          <Button size="sm" variant="outline" onClick={() => setImageVehicleId(vehicle.id)}>
            <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" /> Images
          </Button>
          {!vehicle.is_archived ? (
            <Button size="sm" variant="ghost" onClick={() => setArchiveTarget(vehicle)}>
              <Archive className="h-3.5 w-3.5" aria-hidden="true" /> Archive
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold tracking-[0.18em] text-primary uppercase">Inventory</p>
          <h1 className="mt-1 text-2xl font-bold text-ink sm:text-3xl">Vehicle management</h1>
          <p className="mt-1 text-sm text-muted">Create vehicles, manage specifications and upload safely validated images.</p>
        </div>
        <Button
          onClick={() => {
            setEditing(null);
            setFormOpen(true);
          }}
        >
          <Plus className="h-4 w-4" aria-hidden="true" /> New vehicle
        </Button>
      </div>

      {actionError ? <Alert tone="danger" title="Action failed">{actionError}</Alert> : null}

      <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-border bg-surface p-4">
        <div className="relative min-w-56 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden="true" />
          <Input
            aria-label="Search vehicles"
            type="search"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
            placeholder="Search make, model, variant or city…"
            className="pl-9"
          />
        </div>
        <div className="inline-flex rounded-xl border border-border bg-bg p-1" role="tablist" aria-label="Archive filter">
          {(["active", "archived", "all"] as const).map((value) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={archivedFilter === value}
              onClick={() => { setArchivedFilter(value); setPage(1); }}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold capitalize transition ${archivedFilter === value ? "bg-primary text-[#04130d]" : "text-muted hover:text-ink"}`}
            >
              {value}
            </button>
          ))}
        </div>
      </div>

      {query.isError ? (
        <ErrorState title="Couldn't load vehicles" message={errorMessage(query.error)} onRetry={() => query.refetch()} />
      ) : (
        <>
          <DataTable
            columns={columns}
            rows={data?.results ?? []}
            rowKey={(vehicle) => vehicle.id}
            loading={query.isLoading}
            caption="Vehicle records"
            empty={
              <EmptyState
                icon={<Car className="h-5 w-5" />}
                title="No vehicles found"
                description="Create a vehicle to attach it to an auction, or adjust your search and archive filter."
                action={
                  <Button
                    onClick={() => {
                      setEditing(null);
                      setFormOpen(true);
                    }}
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" /> New vehicle
                  </Button>
                }
              />
            }
          />
          {data ? <p className="text-xs text-muted">{data.count} vehicle records</p> : null}
          {data ? <Pagination page={data.page} totalPages={data.total_pages} onPageChange={setPage} /> : null}
        </>
      )}

      <VehicleFormDialog open={formOpen} vehicle={editing} onClose={() => setFormOpen(false)} />
      <ImageManagerDialog vehicle={imageVehicle} onClose={() => setImageVehicleId(null)} />
      <ConfirmDialog
        open={Boolean(archiveTarget)}
        title="Archive this vehicle?"
        description={
          archiveTarget
            ? `${archiveTarget.title} will be hidden from public pages and cannot be used in new auctions. Vehicles attached to draft, upcoming or live auctions cannot be archived.`
            : ""
        }
        confirmLabel="Archive vehicle"
        loading={archiveMutation.isPending}
        onConfirm={() => archiveTarget && archiveMutation.mutate(archiveTarget)}
        onCancel={() => setArchiveTarget(null)}
      />
    </div>
  );
}
