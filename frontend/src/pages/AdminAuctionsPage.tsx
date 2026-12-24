import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { Activity, Ban, CheckCircle2, FileSearch, Pencil, Plus, Search, Send } from "lucide-react";
import { Link } from "react-router-dom";

import { Alert } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog, Dialog } from "@/components/ui/Dialog";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/Field";
import { Pagination } from "@/components/ui/Pagination";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { AuctionStatusBadge } from "@/features/auctions/components/AuctionStatusBadge";
import { adminApi } from "@/features/admin/api";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { errorMessage, isApiError } from "@/lib/api";
import { formatDateTime, formatMoney, fromDateTimeLocalValue, toDateTimeLocalValue } from "@/lib/formatters";
import type { AdminAuction, AdminAuctionPayload, VehicleDetail } from "@/types/api";

const moneyRegex = /^\d+(\.\d{1,2})?$/;

const auctionSchema = z
  .object({
    vehicle_id: z.string().min(1, "Select a vehicle"),
    title: z.string().max(220, "Title is too long").optional(),
    description: z.string().optional(),
    currency: z.string().trim().regex(/^[A-Za-z]{3}$/, "Use a 3-letter ISO currency code"),
    starting_price: z.string().regex(moneyRegex, "Enter an amount like 2500000 or 2500000.00"),
    minimum_increment: z.string().regex(moneyRegex, "Enter an increment with up to 2 decimals"),
    reserve_price: z.string().regex(moneyRegex, "Enter a reserve with up to 2 decimals").or(z.literal("")),
    start_at: z.string().min(1, "Start time is required"),
    end_at: z.string().min(1, "End time is required"),
    anti_sniping_enabled: z.boolean(),
    extension_seconds: z.string().regex(/^\d+$/, "Enter whole seconds"),
    maximum_extensions: z.string().regex(/^\d*$/, "Enter a whole number or leave empty"),
    is_featured: z.boolean(),
  })
  .refine((values) => new Date(values.end_at).getTime() > new Date(values.start_at).getTime(), {
    path: ["end_at"],
    message: "End time must be after the start time",
  })
  .refine((values) => Number(values.starting_price) > 0, {
    path: ["starting_price"],
    message: "Starting price must be greater than zero",
  })
  .refine((values) => Number(values.minimum_increment) > 0, {
    path: ["minimum_increment"],
    message: "Minimum increment must be greater than zero",
  })
  .refine((values) => !values.reserve_price || Number(values.reserve_price) >= Number(values.starting_price), {
    path: ["reserve_price"],
    message: "Reserve price cannot be lower than the starting price",
  });
type AuctionFormValues = z.infer<typeof auctionSchema>;

function defaultAuctionForm(vehicles: VehicleDetail[]): AuctionFormValues {
  const now = new Date();
  const start = new Date(now.getTime() + 2 * 60 * 60 * 1000);
  const end = new Date(now.getTime() + 5 * 60 * 60 * 1000);
  return {
    vehicle_id: vehicles[0]?.id ?? "",
    title: "",
    description: "",
    currency: "PKR",
    starting_price: "2500000.00",
    minimum_increment: "50000.00",
    reserve_price: "",
    start_at: toDateTimeLocalValue(start.toISOString()),
    end_at: toDateTimeLocalValue(end.toISOString()),
    anti_sniping_enabled: true,
    extension_seconds: "30",
    maximum_extensions: "3",
    is_featured: false,
  };
}

function toAuctionForm(auction: AdminAuction): AuctionFormValues {
  return {
    vehicle_id: auction.vehicle.id,
    title: auction.title,
    description: auction.description,
    currency: auction.currency,
    starting_price: auction.starting_price,
    minimum_increment: auction.minimum_increment,
    reserve_price: auction.reserve_price ?? "",
    start_at: toDateTimeLocalValue(auction.start_at),
    end_at: toDateTimeLocalValue(auction.end_at),
    anti_sniping_enabled: auction.anti_sniping_enabled,
    extension_seconds: String(auction.extension_seconds),
    maximum_extensions: auction.maximum_extensions === null ? "" : String(auction.maximum_extensions),
    is_featured: auction.is_featured,
  };
}

function isCriticalLocked(auction: AdminAuction | null): boolean {
  if (!auction) return false;
  return auction.bids_count > 0 || !["DRAFT", "UPCOMING"].includes(auction.status);
}

function AuctionFormDialog({
  open,
  auction,
  vehicles,
  onClose,
}: {
  open: boolean;
  auction: AdminAuction | null;
  vehicles: VehicleDetail[];
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const locked = isCriticalLocked(auction);
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<AuctionFormValues>({ resolver: zodResolver(auctionSchema), defaultValues: defaultAuctionForm(vehicles) });

  useEffect(() => {
    if (!open) return;
    setFormError(null);
    reset(auction ? toAuctionForm(auction) : defaultAuctionForm(vehicles));
  }, [open, auction, vehicles, reset]);

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    const startIso = fromDateTimeLocalValue(values.start_at);
    const endIso = fromDateTimeLocalValue(values.end_at);
    if (!startIso || !endIso) {
      setFormError("Enter valid start and end date-times.");
      return;
    }
    const full: AdminAuctionPayload = {
      vehicle_id: values.vehicle_id,
      title: values.title?.trim() ?? "",
      description: values.description?.trim() ?? "",
      currency: values.currency.trim().toUpperCase(),
      starting_price: values.starting_price.trim(),
      minimum_increment: values.minimum_increment.trim(),
      reserve_price: values.reserve_price.trim() ? values.reserve_price.trim() : null,
      start_at: startIso,
      end_at: endIso,
      anti_sniping_enabled: values.anti_sniping_enabled,
      extension_seconds: Number(values.extension_seconds),
      maximum_extensions: values.maximum_extensions.trim() === "" ? null : Number(values.maximum_extensions),
      is_featured: values.is_featured,
    };
    try {
      if (auction && locked) {
        await adminApi.updateAuction(auction.id, {
          title: full.title,
          description: full.description,
          anti_sniping_enabled: full.anti_sniping_enabled,
          extension_seconds: full.extension_seconds,
          maximum_extensions: full.maximum_extensions,
          is_featured: full.is_featured,
        });
      } else if (auction) {
        await adminApi.updateAuction(auction.id, full);
      } else {
        await adminApi.createAuction(full);
      }
      await queryClient.invalidateQueries({ queryKey: ["admin", "auctions"] });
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
      title={auction ? `Edit auction · ${auction.title}` : "New auction"}
      description={
        locked
          ? "Bidding has started or bids exist. Prices, reserve, schedule and vehicle are locked; only non-critical settings can be changed."
          : "Save as a draft first, then publish it to the upcoming schedule."
      }
      size="xl"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button onClick={onSubmit} loading={isSubmitting}>
            {auction ? "Save changes" : "Create draft auction"}
          </Button>
        </>
      }
    >
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        {formError ? <Alert tone="danger">{formError}</Alert> : null}
        {locked ? <Alert tone="info">Critical fields are locked for this auction because it is live or already has bids.</Alert> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Vehicle" htmlFor="a-vehicle" error={errors.vehicle_id?.message} required>
            <Select id="a-vehicle" disabled={locked} {...register("vehicle_id")}>
              <option value="">Select a vehicle…</option>
              {vehicles.map((vehicle) => (
                <option key={vehicle.id} value={vehicle.id}>
                  {vehicle.title} ({vehicle.location || vehicle.registration_city || "No location"})
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Auction title (optional)" htmlFor="a-title" error={errors.title?.message} hint="Generated from vehicle details when left empty.">
            <Input id="a-title" {...register("title")} placeholder="Auto-generated from the vehicle" />
          </Field>
        </div>
        <Field label="Description / auction notes" htmlFor="a-description" error={errors.description?.message}>
          <Textarea id="a-description" rows={2} {...register("description")} placeholder="Notes displayed on the auction page." />
        </Field>
        <div className="grid gap-4 sm:grid-cols-4">
          <Field label="Currency" htmlFor="a-currency" error={errors.currency?.message} required>
            <Input id="a-currency" disabled={locked} maxLength={3} {...register("currency")} />
          </Field>
          <Field label="Starting price" htmlFor="a-starting" error={errors.starting_price?.message} required>
            <Input id="a-starting" disabled={locked} inputMode="decimal" {...register("starting_price")} />
          </Field>
          <Field label="Min. increment" htmlFor="a-increment" error={errors.minimum_increment?.message} required>
            <Input id="a-increment" disabled={locked} inputMode="decimal" {...register("minimum_increment")} />
          </Field>
          <Field label="Reserve price (optional)" htmlFor="a-reserve" error={errors.reserve_price?.message}>
            <Input id="a-reserve" disabled={locked} inputMode="decimal" placeholder="No reserve" {...register("reserve_price")} />
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Start date & time (your local time)" htmlFor="a-start" error={errors.start_at?.message} required>
            <Input id="a-start" type="datetime-local" disabled={locked} {...register("start_at")} />
          </Field>
          <Field label="End date & time (your local time)" htmlFor="a-end" error={errors.end_at?.message} required>
            <Input id="a-end" type="datetime-local" disabled={locked} {...register("end_at")} />
          </Field>
        </div>
        <div className="rounded-xl border border-border bg-black/20 p-4">
          <p className="text-xs font-semibold tracking-wider text-muted uppercase">Anti-sniping & visibility</p>
          <div className="mt-3 grid gap-4 sm:grid-cols-3">
            <Field label="Extension seconds" htmlFor="a-ext" error={errors.extension_seconds?.message} hint="Window and extension length.">
              <Input id="a-ext" inputMode="numeric" {...register("extension_seconds")} />
            </Field>
            <Field label="Maximum extensions" htmlFor="a-maxext" error={errors.maximum_extensions?.message} hint="Empty = unlimited.">
              <Input id="a-maxext" inputMode="numeric" placeholder="Unlimited" {...register("maximum_extensions")} />
            </Field>
            <div className="flex flex-col justify-center gap-2.5 pt-5">
              <Checkbox label="Anti-sniping enabled" {...register("anti_sniping_enabled")} />
              <Checkbox label="Feature on landing page" {...register("is_featured")} />
            </div>
          </div>
        </div>
      </form>
    </Dialog>
  );
}

type ReasonAction = { type: "cancel" | "close"; auction: AdminAuction } | null;

export function AdminAuctionsPage() {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const debouncedSearch = useDebouncedValue(search, 350);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<AdminAuction | null>(null);
  const [publishTarget, setPublishTarget] = useState<AdminAuction | null>(null);
  const [reasonAction, setReasonAction] = useState<ReasonAction>(null);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ["admin", "auctions", page, debouncedSearch, statusFilter],
    queryFn: () =>
      adminApi.listAuctions({ page, page_size: 10, q: debouncedSearch || undefined, status: statusFilter || undefined }),
  });
  const vehiclesQuery = useQuery({
    queryKey: ["admin", "vehicles", "options"],
    queryFn: () => adminApi.listVehicles({ page_size: 100, archived: false }),
    staleTime: 60_000,
  });
  const data = query.data;

  const refreshAll = async () => {
    await queryClient.invalidateQueries({ queryKey: ["admin", "auctions"] });
    await queryClient.invalidateQueries({ queryKey: ["admin", "dashboard"] });
    await queryClient.invalidateQueries({ queryKey: ["auction-lists"] });
  };

  const publishMutation = useMutation({
    mutationFn: (auction: AdminAuction) => adminApi.publishAuction(auction.id),
    onSuccess: async () => {
      setPublishTarget(null);
      setActionError(null);
      await refreshAll();
    },
    onError: (error) => {
      setPublishTarget(null);
      setActionError(errorMessage(error));
    },
  });

  const reasonMutation = useMutation({
    mutationFn: async ({ type, auction, text }: { type: "cancel" | "close"; auction: AdminAuction; text: string }) => {
      if (type === "cancel") return adminApi.cancelAuction(auction.id, text);
      return adminApi.closeAuction(auction.id, text);
    },
    onSuccess: async () => {
      setReasonAction(null);
      setReason("");
      setReasonError(null);
      await refreshAll();
    },
    onError: (error) => setReasonError(isApiError(error) ? error.message : errorMessage(error)),
  });

  const submitReason = () => {
    if (!reasonAction) return;
    if (reason.trim().length < 3) {
      setReasonError("Please provide a clear reason (at least 3 characters).");
      return;
    }
    setReasonError(null);
    reasonMutation.mutate({ type: reasonAction.type, auction: reasonAction.auction, text: reason.trim() });
  };

  const columns: Column<AdminAuction>[] = [
    {
      key: "auction",
      header: "Auction",
      render: (auction) => (
        <div className="flex items-center gap-3">
          <div className="h-12 w-16 shrink-0 overflow-hidden rounded-lg bg-black/40">
            {auction.vehicle.primary_image ? <img src={auction.vehicle.primary_image} alt={auction.title} className="h-full w-full object-cover" loading="lazy" /> : null}
          </div>
          <div className="min-w-0">
            <Link to={`/auctions/${auction.id}`} className="block max-w-56 truncate font-semibold text-ink hover:text-primary">
              {auction.title}
            </Link>
            <p className="text-xs text-muted">Created by {auction.created_by_email ?? "system"}</p>
          </div>
        </div>
      ),
    },
    { key: "status", header: "Status", render: (auction) => <AuctionStatusBadge status={auction.status} /> },
    {
      key: "price",
      header: "Price",
      render: (auction) => (
        <div>
          <p className="font-semibold tabular-nums">{formatMoney(auction.current_price, auction.currency)}</p>
          <p className="text-xs text-muted tabular-nums">
            Start {formatMoney(auction.starting_price, auction.currency)} · Inc {formatMoney(auction.minimum_increment, auction.currency)}
          </p>
          {auction.reserve_price ? <p className="text-xs text-warning tabular-nums">Reserve {formatMoney(auction.reserve_price, auction.currency)}</p> : null}
        </div>
      ),
    },
    {
      key: "bids",
      header: "Bids",
      render: (auction) => (
        <div>
          <p className="font-semibold tabular-nums">{auction.bids_count}</p>
          <p className="text-xs text-muted">{auction.last_bid_at ? `Last ${formatDateTime(auction.last_bid_at)}` : "No bids yet"}</p>
        </div>
      ),
    },
    {
      key: "schedule",
      header: "Schedule",
      render: (auction) => (
        <div className="text-xs text-muted">
          <p>Start {formatDateTime(auction.start_at)}</p>
          <p>End {formatDateTime(auction.effective_end_at)}</p>
          {auction.extension_count > 0 ? <p className="text-warning">Extended ×{auction.extension_count}</p> : null}
        </div>
      ),
    },
    {
      key: "actions",
      header: "Actions",
      render: (auction) => {
        const ended = ["COMPLETED", "CANCELLED", "UNSOLD"].includes(auction.status);
        return (
          <div className="flex flex-wrap gap-1.5">
            {auction.status === "DRAFT" ? (
              <Button size="sm" onClick={() => setPublishTarget(auction)}>
                <Send className="h-3.5 w-3.5" aria-hidden="true" /> Publish
              </Button>
            ) : null}
            {!ended ? (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setEditing(auction);
                  setFormOpen(true);
                }}
              >
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" /> Edit
              </Button>
            ) : null}
            <Link
              to={`/admin/monitoring?auction=${auction.id}`}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border px-3 text-xs font-semibold text-ink transition hover:border-primary/50 hover:text-primary"
            >
              <FileSearch className="h-3.5 w-3.5" aria-hidden="true" /> Bids
            </Link>
            {!ended ? (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setReason("");
                  setReasonError(null);
                  setReasonAction({ type: "cancel", auction });
                }}
              >
                <Ban className="h-3.5 w-3.5" aria-hidden="true" /> Cancel
              </Button>
            ) : null}
            {["LIVE", "UPCOMING"].includes(auction.status) ? (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setReason("");
                  setReasonError(null);
                  setReasonAction({ type: "close", auction });
                }}
              >
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> Close
              </Button>
            ) : null}
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold tracking-[0.18em] text-primary uppercase">Auction control</p>
          <h1 className="mt-1 text-2xl font-bold text-ink sm:text-3xl">Auction management</h1>
          <p className="mt-1 text-sm text-muted">Create drafts, publish schedules, monitor bids and finalize outcomes.</p>
        </div>
        <Button
          onClick={() => {
            setEditing(null);
            setFormOpen(true);
          }}
        >
          <Plus className="h-4 w-4" aria-hidden="true" /> New auction
        </Button>
      </div>

      {actionError ? <Alert tone="danger" title="Action failed">{actionError}</Alert> : null}

      <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-border bg-surface p-4">
        <div className="relative min-w-56 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden="true" />
          <Input
            aria-label="Search auctions"
            type="search"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
            placeholder="Search title, make or model…"
            className="pl-9"
          />
        </div>
        <Field label="Status" htmlFor="admin-auction-status" className="w-full sm:w-44">
          <Select
            id="admin-auction-status"
            value={statusFilter}
            onChange={(event) => {
              setStatusFilter(event.target.value);
              setPage(1);
            }}
          >
            <option value="">All statuses</option>
            {["DRAFT", "UPCOMING", "LIVE", "COMPLETED", "UNSOLD", "CANCELLED"].map((status) => (
              <option key={status} value={status}>
                {status.charAt(0) + status.slice(1).toLowerCase()}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      {query.isError ? (
        <ErrorState title="Couldn't load auctions" message={errorMessage(query.error)} onRetry={() => query.refetch()} />
      ) : (
        <>
          <DataTable
            columns={columns}
            rows={data?.results ?? []}
            rowKey={(auction) => auction.id}
            loading={query.isLoading}
            caption="Auction records"
            empty={
              <EmptyState
                icon={<Activity className="h-5 w-5" />}
                title="No auctions found"
                description="Create a draft auction from an existing vehicle, or change the status filter."
              />
            }
          />
          {data ? <Pagination page={data.page} totalPages={data.total_pages} onPageChange={setPage} /> : null}
        </>
      )}

      <AuctionFormDialog
        open={formOpen}
        auction={editing}
        vehicles={vehiclesQuery.data?.results ?? []}
        onClose={() => setFormOpen(false)}
      />

      <ConfirmDialog
        open={Boolean(publishTarget)}
        title="Publish this auction?"
        description={
          publishTarget
            ? `"${publishTarget.title}" will be published as UPCOMING and will go LIVE automatically at ${formatDateTime(publishTarget.start_at)}. Draft settings can still be edited before the auction starts.`
            : ""
        }
        confirmLabel="Publish auction"
        tone="primary"
        loading={publishMutation.isPending}
        onConfirm={() => publishTarget && publishMutation.mutate(publishTarget)}
        onCancel={() => setPublishTarget(null)}
      />

      <Dialog
        open={Boolean(reasonAction)}
        onClose={() => setReasonAction(null)}
        title={reasonAction?.type === "cancel" ? "Cancel auction" : "Close auction manually"}
        description={
          reasonAction?.type === "cancel"
            ? "Cancelling is irreversible. Existing bids are preserved for audit purposes and affected bidders are notified."
            : "Manual close finalizes the auction immediately using the same reserve-price and winner rules as an automatic close."
        }
        size="sm"
        footer={
          <>
            <Button variant="outline" onClick={() => setReasonAction(null)} disabled={reasonMutation.isPending}>
              Keep auction
            </Button>
            <Button variant={reasonAction?.type === "cancel" ? "danger" : "primary"} onClick={submitReason} loading={reasonMutation.isPending}>
              {reasonAction?.type === "cancel" ? "Cancel auction" : "Finalize auction"}
            </Button>
          </>
        }
      >
        <div className="space-y-2">
          <Field label="Reason (recorded in the audit log)" htmlFor="reason-input" error={reasonError ?? undefined} required>
            <Textarea
              id="reason-input"
              rows={3}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder={reasonAction?.type === "cancel" ? "e.g. Owner withdrew the vehicle" : "e.g. Closing early at owner's request"}
            />
          </Field>
          {reasonAction?.auction ? (
            <p className="text-xs text-muted">
              Auction: <span className="font-medium text-ink">{reasonAction.auction.title}</span> ·{" "}
              {reasonAction.auction.bids_count} accepted {reasonAction.auction.bids_count === 1 ? "bid" : "bids"}
            </p>
          ) : null}
        </div>
      </Dialog>
    </div>
  );
}
