import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { FileClock, Search } from "lucide-react";

import { Badge } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Field, Input, Select } from "@/components/ui/Field";
import { Pagination } from "@/components/ui/Pagination";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { adminApi } from "@/features/admin/api";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { errorMessage } from "@/lib/api";
import { formatDateTime } from "@/lib/formatters";
import type { AuditLogItem } from "@/types/api";

const ENTITY_TYPES = ["Auction", "Vehicle", "User"];
const ACTION_SUGGESTIONS = [
  "AUCTION_CREATED",
  "AUCTION_PUBLISHED",
  "AUCTION_UPDATED",
  "AUCTION_STARTED",
  "AUCTION_EXTENDED",
  "AUCTION_CLOSED",
  "AUCTION_CANCELLED",
  "VEHICLE_CREATED",
  "VEHICLE_UPDATED",
  "VEHICLE_ARCHIVED",
  "VEHICLE_IMAGES_UPLOADED",
  "VEHICLE_IMAGE_DELETED",
  "USER_SUSPENDED",
  "USER_REACTIVATED",
];

export function AdminAuditLogPage() {
  const [page, setPage] = useState(1);
  const [action, setAction] = useState("");
  const [entityType, setEntityType] = useState("");
  const [actor, setActor] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [detail, setDetail] = useState<AuditLogItem | null>(null);
  const debouncedAction = useDebouncedValue(action, 350);
  const debouncedActor = useDebouncedValue(actor, 350);

  const query = useQuery({
    queryKey: ["admin", "audit-logs", page, debouncedAction, entityType, debouncedActor, dateFrom, dateTo],
    queryFn: () =>
      adminApi.listAuditLogs({
        page,
        page_size: 12,
        action: debouncedAction || undefined,
        entity_type: entityType || undefined,
        actor: debouncedActor || undefined,
        date_from: dateFrom || undefined,
        date_to: dateTo || undefined,
      }),
  });
  const data = query.data;
  const hasFilters = Boolean(action || entityType || actor || dateFrom || dateTo);

  const clearFilters = () => {
    setAction("");
    setEntityType("");
    setActor("");
    setDateFrom("");
    setDateTo("");
    setPage(1);
  };

  const columns: Column<AuditLogItem>[] = [
    { key: "time", header: "Timestamp", render: (log) => <span className="text-xs text-muted">{formatDateTime(log.created_at)}</span> },
    {
      key: "actor",
      header: "Actor",
      render: (log) => (
        <div className="text-xs">
          <p className="font-medium text-ink">{log.actor_name ?? "System"}</p>
          <p className="text-muted">{log.actor_email ?? "automated job"}</p>
        </div>
      ),
    },
    { key: "action", header: "Action", render: (log) => <Badge tone="neutral">{log.action}</Badge> },
    {
      key: "entity",
      header: "Entity",
      render: (log) => (
        <div className="text-xs">
          <p className="font-medium text-ink">{log.entity_type}</p>
          <code className="text-muted">{log.entity_id ? log.entity_id.slice(0, 8) : "—"}</code>
        </div>
      ),
    },
    {
      key: "reason",
      header: "Reason",
      render: (log) => <p className="max-w-56 truncate text-xs text-muted" title={log.reason}>{log.reason || "—"}</p>,
    },
    {
      key: "detail",
      header: "",
      render: (log) => (
        <Button size="sm" variant="outline" onClick={() => setDetail(log)}>
          View changes
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <p className="text-[11px] font-semibold tracking-[0.18em] text-primary uppercase">Compliance</p>
        <h1 className="mt-1 text-2xl font-bold text-ink sm:text-3xl">Audit log</h1>
        <p className="mt-1 text-sm text-muted">
          Append-only record of privileged and lifecycle actions with actor, timestamp, reason and sanitized before/after values.
        </p>
      </div>

      <div className="grid gap-3 rounded-2xl border border-border bg-surface p-4 sm:grid-cols-2 lg:grid-cols-5">
        <Field label="Action" htmlFor="audit-action">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-muted" aria-hidden="true" />
            <Input
              id="audit-action"
              list="audit-action-list"
              value={action}
              onChange={(event) => { setAction(event.target.value); setPage(1); }}
              placeholder="e.g. AUCTION_CLOSED"
              className="pl-8"
            />
            <datalist id="audit-action-list">
              {ACTION_SUGGESTIONS.map((item) => (
                <option key={item} value={item} />
              ))}
            </datalist>
          </div>
        </Field>
        <Field label="Entity type" htmlFor="audit-entity">
          <Select id="audit-entity" value={entityType} onChange={(event) => { setEntityType(event.target.value); setPage(1); }}>
            <option value="">All entities</option>
            {ENTITY_TYPES.map((item) => (
              <option key={item} value={item}>{item}</option>
            ))}
          </Select>
        </Field>
        <Field label="Actor" htmlFor="audit-actor">
          <Input id="audit-actor" value={actor} onChange={(event) => { setActor(event.target.value); setPage(1); }} placeholder="Email or name" />
        </Field>
        <Field label="From date" htmlFor="audit-from">
          <Input id="audit-from" type="date" value={dateFrom} onChange={(event) => { setDateFrom(event.target.value); setPage(1); }} />
        </Field>
        <Field label="To date" htmlFor="audit-to">
          <Input id="audit-to" type="date" value={dateTo} onChange={(event) => { setDateTo(event.target.value); setPage(1); }} />
        </Field>
        {hasFilters ? (
          <div className="lg:col-span-5">
            <Button variant="ghost" size="sm" onClick={clearFilters}>Clear filters</Button>
          </div>
        ) : null}
      </div>

      {query.isError ? (
        <ErrorState title="Couldn't load audit records" message={errorMessage(query.error)} onRetry={() => query.refetch()} />
      ) : (
        <>
          <DataTable
            columns={columns}
            rows={data?.results ?? []}
            rowKey={(log) => log.id}
            loading={query.isLoading}
            caption="Audit log entries"
            empty={
              <EmptyState
                icon={<FileClock className="h-5 w-5" />}
                title={hasFilters ? "No audit entries match these filters" : "No audit activity yet"}
                description={hasFilters ? "Try clearing filters or widening the date range." : "Privileged actions such as publishing auctions, suspending users and finalizing results will appear here."}
                action={hasFilters ? <Button variant="secondary" onClick={clearFilters}>Clear filters</Button> : undefined}
              />
            }
          />
          {data ? <p className="text-xs text-muted">{data.count} audit entries</p> : null}
          {data ? <Pagination page={data.page} totalPages={data.total_pages} onPageChange={setPage} /> : null}
        </>
      )}

      <Dialog
        open={Boolean(detail)}
        onClose={() => setDetail(null)}
        title={detail ? `${detail.action} · ${detail.entity_type}` : "Audit entry"}
        description={detail ? `${formatDateTime(detail.created_at)} · ${detail.actor_email ?? "System"}${detail.entity_id ? ` · ${detail.entity_id}` : ""}` : undefined}
        size="lg"
        footer={<Button variant="outline" onClick={() => setDetail(null)}>Close</Button>}
      >
        {detail ? (
          <div className="space-y-4 text-sm">
            {detail.reason ? (
              <div>
                <p className="text-xs font-semibold tracking-wider text-muted uppercase">Reason</p>
                <p className="mt-1 text-ink">{detail.reason}</p>
              </div>
            ) : null}
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <p className="text-xs font-semibold tracking-wider text-muted uppercase">Before</p>
                <pre className="scrollbar-thin mt-1.5 max-h-72 overflow-auto rounded-xl border border-border bg-black/35 p-3 text-xs leading-relaxed text-muted">
                  {JSON.stringify(detail.before_data, null, 2)}
                </pre>
              </div>
              <div>
                <p className="text-xs font-semibold tracking-wider text-muted uppercase">After</p>
                <pre className="scrollbar-thin mt-1.5 max-h-72 overflow-auto rounded-xl border border-primary/25 bg-primary/[0.04] p-3 text-xs leading-relaxed text-ink">
                  {JSON.stringify(detail.after_data, null, 2)}
                </pre>
              </div>
            </div>
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}
