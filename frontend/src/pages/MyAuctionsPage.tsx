import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Gavel } from "lucide-react";
import { Link } from "react-router-dom";

import { Badge, type BadgeTone } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Pagination } from "@/components/ui/Pagination";
import { CardGridSkeleton, EmptyState, ErrorState } from "@/components/ui/States";
import { AuctionStatusBadge } from "@/features/auctions/components/AuctionStatusBadge";
import { CountdownTimer } from "@/features/auctions/components/CountdownTimer";
import { bidderApi } from "@/features/bidder-dashboard/api";
import { errorMessage } from "@/lib/api";
import { formatDateTime, formatMoney, MY_STATUS_LABELS } from "@/lib/formatters";
import type { MyAuctionStatus } from "@/types/api";

const MY_STATUS_TONE: Record<MyAuctionStatus, BadgeTone> = {
  LEADING: "success",
  OUTBID: "warning",
  WON: "success",
  LOST: "danger",
  JOINED: "info",
  UPCOMING: "upcoming",
  CANCELLED: "danger",
  NOT_SOLD: "warning",
};

export function MyAuctionsPage() {
  const [tab, setTab] = useState<"active" | "all">("active");
  const [page, setPage] = useState(1);
  const query = useQuery({
    queryKey: ["me", "auctions", tab, page],
    queryFn: () => bidderApi.myAuctions({ active: tab === "active", page, page_size: 9 }),
  });

  const data = query.data;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold tracking-[0.18em] text-primary uppercase">Bidding activity</p>
          <h1 className="mt-1 text-2xl font-bold text-ink sm:text-3xl">My auctions</h1>
          <p className="mt-1 text-sm text-muted">Auctions you have joined or bid in, with your current position.</p>
        </div>
        <div className="inline-flex rounded-xl border border-border bg-surface p-1" role="tablist" aria-label="Auction filter">
          {(["active", "all"] as const).map((value) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={tab === value}
              onClick={() => {
                setTab(value);
                setPage(1);
              }}
              className={`rounded-lg px-3.5 py-2 text-sm font-semibold transition ${
                tab === value ? "bg-primary text-[#04130d]" : "text-muted hover:text-ink"
              }`}
            >
              {value === "active" ? "Active" : "All auctions"}
            </button>
          ))}
        </div>
      </div>

      {query.isLoading ? (
        <CardGridSkeleton count={3} className="lg:grid-cols-2" />
      ) : query.isError ? (
        <ErrorState title="Couldn't load your auctions" message={errorMessage(query.error)} onRetry={() => query.refetch()} />
      ) : data && data.results.length === 0 ? (
        <EmptyState
          icon={<Gavel className="h-5 w-5" />}
          title={tab === "active" ? "No active auctions yet" : "You haven't joined any auctions yet"}
          description="Join a live or upcoming auction to track it here and see whether you are leading."
          action={
            <Link to="/auctions/live" className="inline-flex h-12 items-center rounded-xl bg-primary px-5 text-sm font-semibold text-[#04130d] hover:bg-primary-hover">
              Browse live auctions
            </Link>
          }
        />
      ) : data ? (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
            {data.results.map((auction) => {
              const isRunning = auction.status === "LIVE" || auction.status === "UPCOMING";
              return (
                <article key={auction.id} className="card-surface overflow-hidden p-4 transition hover:border-primary/45">
                  <div className="flex gap-4">
                    <Link to={`/auctions/${auction.id}`} className="block h-24 w-36 shrink-0 overflow-hidden rounded-xl bg-black/40">
                      {auction.vehicle.primary_image ? (
                        <img src={auction.vehicle.primary_image} alt={auction.vehicle.title} className="h-full w-full object-cover" loading="lazy" />
                      ) : null}
                    </Link>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <AuctionStatusBadge status={auction.status} />
                        <Badge tone={MY_STATUS_TONE[auction.my_status]}>{MY_STATUS_LABELS[auction.my_status]}</Badge>
                      </div>
                      <h2 className="mt-1.5 truncate text-base font-semibold text-ink">
                        <Link to={`/auctions/${auction.id}`} className="hover:text-primary">
                          {auction.title}
                        </Link>
                      </h2>
                      <p className="mt-0.5 text-xs text-muted">
                        {auction.vehicle.year} · {auction.vehicle.location || auction.vehicle.registration_city || "Location TBC"}
                      </p>
                    </div>
                  </div>

                  <dl className="mt-4 grid grid-cols-2 gap-3 rounded-xl border border-border bg-black/20 p-3 text-sm sm:grid-cols-3">
                    <div>
                      <dt className="text-[11px] tracking-wider text-muted uppercase">Current highest</dt>
                      <dd className="mt-0.5 font-semibold text-ink tabular-nums">{formatMoney(auction.current_price, auction.currency)}</dd>
                    </div>
                    <div>
                      <dt className="text-[11px] tracking-wider text-muted uppercase">My highest bid</dt>
                      <dd className="mt-0.5 font-semibold text-ink tabular-nums">
                        {auction.my_highest_bid ? formatMoney(auction.my_highest_bid, auction.currency) : "—"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[11px] tracking-wider text-muted uppercase">{auction.status === "UPCOMING" ? "Starts" : auction.status === "LIVE" ? "Ends in" : "Result"}</dt>
                      <dd className="mt-0.5 font-semibold text-ink">
                        {auction.status === "LIVE" ? (
                          <CountdownTimer target={auction.effective_end_at} serverTime={auction.server_time ?? null} status="LIVE" size="sm" />
                        ) : auction.status === "UPCOMING" ? (
                          formatDateTime(auction.start_at)
                        ) : auction.result ? (
                          auction.result.result_status === "SOLD" ? formatMoney(auction.result.final_amount, auction.currency) : "No sale"
                        ) : (
                          "—"
                        )}
                      </dd>
                    </div>
                  </dl>

                  <div className="mt-3 flex items-center justify-between gap-2">
                    <p className="text-xs text-muted">
                      {auction.joined_at ? `Joined ${formatDateTime(auction.joined_at)}` : `Last bid ${auction.my_latest_bid ? formatDateTime(auction.my_latest_bid.created_at) : "—"}`}
                    </p>
                    <Link to={`/auctions/${auction.id}`}>
                      <Button variant={isRunning ? "primary" : "secondary"} size="sm">
                        {auction.status === "LIVE" ? "Open auction room" : "View auction"}
                      </Button>
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
          <Pagination page={data.page} totalPages={data.total_pages} onPageChange={setPage} />
        </>
      ) : null}
    </div>
  );
}
