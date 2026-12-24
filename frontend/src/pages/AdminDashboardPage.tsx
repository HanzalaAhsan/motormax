import { useQuery } from "@tanstack/react-query";
import { Activity, Car, CheckCircle2, Clock, Gavel, Radio, ShieldAlert, Users, XCircle } from "lucide-react";

import { Badge, Card, CardHeader } from "@/components/ui/Card";
import { ErrorState, LoadingSkeleton } from "@/components/ui/States";
import { adminApi } from "@/features/admin/api";
import { errorMessage } from "@/lib/api";
import { formatDateTime, formatPercentage } from "@/lib/formatters";
import type { AdminDashboardData } from "@/types/api";

function SeriesBars({ title, description, data, testId }: { title: string; description: string; data: { date: string; count: number }[]; testId: string }) {
  const max = Math.max(1, ...data.map((point) => point.count));
  return (
    <Card>
      <CardHeader title={title} description={description} />
      <div className="p-5">
        <div className="flex h-36 items-end gap-1.5" role="img" aria-label={`${title}: ${data.map((p) => `${p.date}: ${p.count}`).join(", ")}`} data-testid={testId}>
          {data.map((point) => (
            <div key={point.date} className="group relative flex h-full flex-1 flex-col justify-end">
              <div
                className="w-full rounded-t bg-primary/70 transition-all duration-200 group-hover:bg-primary"
                style={{ height: `${point.count === 0 ? 2 : Math.max(6, (point.count / max) * 100)}%` }}
                title={`${point.date}: ${point.count}`}
              />
            </div>
          ))}
        </div>
        <div className="mt-2 flex justify-between text-[10px] text-muted">
          <span>{data[0]?.date.slice(5)}</span>
          <span>{data[Math.floor(data.length / 2)]?.date.slice(5)}</span>
          <span>{data[data.length - 1]?.date.slice(5)}</span>
        </div>
      </div>
    </Card>
  );
}

function MetricCard({ label, value, icon: Icon, accent = "text-ink" }: { label: string; value: number | string; icon: typeof Gavel; accent?: string }) {
  return (
    <div className="card-surface flex items-center justify-between p-4">
      <div>
        <p className="text-[11px] font-medium tracking-wider text-muted uppercase">{label}</p>
        <p className={`mt-1 text-2xl font-extrabold tabular-nums ${accent}`}>{value}</p>
      </div>
      <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/5 text-muted">
        <Icon className="h-5 w-5" aria-hidden="true" />
      </span>
    </div>
  );
}

export function AdminDashboardPage() {
  const query = useQuery({ queryKey: ["admin", "dashboard"], queryFn: adminApi.dashboard });
  const data: AdminDashboardData | undefined = query.data;

  return (
    <div className="space-y-6">
      <div>
        <p className="text-[11px] font-semibold tracking-[0.18em] text-primary uppercase">Operations</p>
        <h1 className="mt-1 text-2xl font-bold text-ink sm:text-3xl">Admin dashboard</h1>
        <p className="mt-1 text-sm text-muted">Live platform metrics and activity aggregates from the backend.</p>
      </div>

      {query.isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 8 }).map((_, index) => (
            <LoadingSkeleton key={index} className="h-24 w-full" />
          ))}
        </div>
      ) : query.isError ? (
        <ErrorState title="Couldn't load admin metrics" message={errorMessage(query.error)} onRetry={() => query.refetch()} />
      ) : data ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <MetricCard label="Total auctions" value={data.metrics.total_auctions} icon={Gavel} />
            <MetricCard label="Live auctions" value={data.metrics.live_auctions} icon={Radio} accent="text-primary" />
            <MetricCard label="Upcoming" value={data.metrics.upcoming_auctions} icon={Clock} accent="text-info" />
            <MetricCard label="Completed" value={data.metrics.completed_auctions} icon={CheckCircle2} accent="text-success" />
            <MetricCard label="Cancelled" value={data.metrics.cancelled_auctions} icon={XCircle} accent="text-danger" />
            <MetricCard label="Unsold" value={data.metrics.unsold_auctions} icon={ShieldAlert} accent="text-warning" />
            <MetricCard label="Registered bidders" value={data.metrics.registered_bidders} icon={Users} />
            <MetricCard label="Accepted bids" value={data.metrics.total_accepted_bids} icon={Activity} accent="text-primary" />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <SeriesBars
              title="Auctions created over time"
              description="New auction records per day (last 14 days)"
              data={data.auctions_created_over_time}
              testId="chart-auctions-over-time"
            />
            <SeriesBars
              title="Bid activity over time"
              description="Accepted bids per day (last 14 days)"
              data={data.bid_activity_over_time}
              testId="chart-bids-over-time"
            />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader title="Auctions by status" description="Current distribution across the lifecycle" />
              <div className="space-y-3 p-5">
                {data.auctions_by_status.map((row) => (
                  <div key={row.status}>
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-muted">{row.label}</span>
                      <span className="font-semibold text-ink tabular-nums">
                        {row.count} <span className="text-xs font-normal text-muted">({formatPercentage(row.count, data.metrics.total_auctions)})</span>
                      </span>
                    </div>
                    <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-white/5">
                      <div className="h-full rounded-full bg-primary/80" style={{ width: `${data.metrics.total_auctions ? (row.count / data.metrics.total_auctions) * 100 : 0}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            </Card>
            <Card>
              <CardHeader title="Most active vehicle categories" description="Accepted bids grouped by body type" />
              <div className="space-y-3 p-5">
                {data.top_categories.length === 0 ? (
                  <p className="text-sm text-muted">No bids have been placed yet.</p>
                ) : (
                  data.top_categories.map((row) => {
                    const max = Math.max(...data.top_categories.map((item) => item.count), 1);
                    return (
                      <div key={row.category}>
                        <div className="flex items-center justify-between text-sm">
                          <span className="text-muted">{row.label}</span>
                          <span className="font-semibold text-ink tabular-nums">{row.count} bids</span>
                        </div>
                        <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-white/5">
                          <div className="h-full rounded-full bg-info/80" style={{ width: `${(row.count / max) * 100}%` }} />
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </Card>
          </div>

          <Card>
            <CardHeader title="Recent activity" description="Latest privileged and lifecycle actions from the audit log" />
            {data.recent_activity.length === 0 ? (
              <p className="p-5 text-sm text-muted">No audit activity recorded yet.</p>
            ) : (
              <ul className="divide-y divide-border/70">
                {data.recent_activity.map((log) => (
                  <li key={log.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone="neutral">{log.action}</Badge>
                      <span className="text-muted">
                        {log.entity_type}
                        {log.entity_id ? ` · ${log.entity_id.slice(0, 8)}` : ""}
                      </span>
                      {log.actor_email ? <span className="text-xs text-muted">by {log.actor_email}</span> : <span className="text-xs text-muted">by system</span>}
                    </div>
                    <span className="text-xs text-muted">{formatDateTime(log.created_at)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <p className="flex items-center gap-2 text-xs text-muted">
            <Car className="h-3.5 w-3.5" aria-hidden="true" /> {data.metrics.total_vehicles} active vehicle records ·{" "}
            {data.metrics.verified_bidders} email-verified bidders
          </p>
        </>
      ) : null}
    </div>
  );
}
