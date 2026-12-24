import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, CheckCheck, CircleDot, Gavel, Trophy, XCircle } from "lucide-react";
import { Link } from "react-router-dom";

import { Button } from "@/components/ui/Button";
import { Pagination } from "@/components/ui/Pagination";
import { EmptyState, ErrorState, LoadingSkeleton } from "@/components/ui/States";
import { notificationsApi } from "@/features/notifications/api";
import { errorMessage } from "@/lib/api";
import { formatDateTime } from "@/lib/formatters";

function iconFor(type: string) {
  if (type === "OUTBID") return <XCircle className="h-4 w-4 text-warning" aria-hidden="true" />;
  if (type === "AUCTION_WON") return <Trophy className="h-4 w-4 text-success" aria-hidden="true" />;
  if (type === "BID_ACCEPTED" || type === "AUCTION_STARTED") return <Gavel className="h-4 w-4 text-primary" aria-hidden="true" />;
  return <Bell className="h-4 w-4 text-muted" aria-hidden="true" />;
}

export function NotificationsPage() {
  const queryClient = useQueryClient();
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [page, setPage] = useState(1);
  const query = useQuery({
    queryKey: ["notifications", "list", unreadOnly, page],
    queryFn: () => notificationsApi.list({ unread: unreadOnly, page, page_size: 12 }),
    refetchInterval: 30_000,
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["notifications"] });
  };

  const markRead = useMutation({
    mutationFn: (id: string) => notificationsApi.markRead(id),
    onSuccess: invalidate,
  });
  const markAll = useMutation({
    mutationFn: notificationsApi.markAllRead,
    onSuccess: invalidate,
  });

  const data = query.data;
  const unreadCount = queryClient.getQueryData<{ unread_count: number }>(["notifications", "unread-count"])?.unread_count;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold tracking-[0.18em] text-primary uppercase">Activity</p>
          <h1 className="mt-1 text-2xl font-bold text-ink sm:text-3xl">Notifications</h1>
          <p className="mt-1 text-sm text-muted">Outbid alerts, bid confirmations and auction results.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-border bg-surface p-1" role="tablist" aria-label="Notification filter">
            <button
              type="button"
              role="tab"
              aria-selected={!unreadOnly}
              onClick={() => { setUnreadOnly(false); setPage(1); }}
              className={`rounded-lg px-3 py-2 text-sm font-semibold transition ${!unreadOnly ? "bg-primary text-[#04130d]" : "text-muted hover:text-ink"}`}
            >
              All
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={unreadOnly}
              onClick={() => { setUnreadOnly(true); setPage(1); }}
              className={`rounded-lg px-3 py-2 text-sm font-semibold transition ${unreadOnly ? "bg-primary text-[#04130d]" : "text-muted hover:text-ink"}`}
            >
              Unread{unreadCount ? ` (${unreadCount})` : ""}
            </button>
          </div>
          <Button variant="secondary" onClick={() => markAll.mutate()} loading={markAll.isPending} disabled={unreadCount === 0}>
            <CheckCheck className="h-4 w-4" aria-hidden="true" /> Mark all read
          </Button>
        </div>
      </div>

      {query.isLoading ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, index) => (
            <LoadingSkeleton key={index} className="h-20 w-full" />
          ))}
        </div>
      ) : query.isError ? (
        <ErrorState title="Couldn't load notifications" message={errorMessage(query.error)} onRetry={() => query.refetch()} />
      ) : data && data.results.length === 0 ? (
        <EmptyState
          icon={<Bell className="h-5 w-5" />}
          title={unreadOnly ? "No unread notifications" : "No notifications yet"}
          description="When you are outbid, a bid is accepted, or an auction ends, updates will appear here."
        />
      ) : data ? (
        <>
          <ul className="space-y-2.5">
            {data.results.map((item) => (
              <li
                key={item.id}
                className={`card-surface flex flex-col gap-3 p-4 transition sm:flex-row sm:items-start sm:justify-between ${
                  item.is_read ? "opacity-75" : "border-primary/25 bg-primary/[0.03]"
                }`}
              >
                <div className="flex gap-3">
                  <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/5">
                    {iconFor(item.type)}
                  </span>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-semibold text-ink">{item.title}</p>
                      {!item.is_read ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold tracking-wide text-primary uppercase">
                          <CircleDot className="h-3 w-3" aria-hidden="true" /> New
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-1 text-sm leading-relaxed text-muted">{item.message}</p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs text-muted">
                      <span>{formatDateTime(item.created_at)}</span>
                      {item.auction_id ? (
                        <Link to={`/auctions/${item.auction_id}`} className="font-semibold text-primary hover:underline">
                          View auction
                        </Link>
                      ) : null}
                    </div>
                  </div>
                </div>
                {!item.is_read ? (
                  <Button variant="outline" size="sm" onClick={() => markRead.mutate(item.id)} loading={markRead.isPending && markRead.variables === item.id}>
                    Mark read
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
          <Pagination page={data.page} totalPages={data.total_pages} onPageChange={setPage} />
        </>
      ) : null}
    </div>
  );
}
