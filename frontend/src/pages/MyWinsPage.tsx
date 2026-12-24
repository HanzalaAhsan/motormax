import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Trophy } from "lucide-react";
import { Link } from "react-router-dom";

import { Badge } from "@/components/ui/Card";
import { Pagination } from "@/components/ui/Pagination";
import { EmptyState, ErrorState, LoadingSkeleton } from "@/components/ui/States";
import { bidderApi } from "@/features/bidder-dashboard/api";
import { errorMessage } from "@/lib/api";
import { formatDateTime, formatMoney } from "@/lib/formatters";

export function MyWinsPage() {
  const [page, setPage] = useState(1);
  const query = useQuery({
    queryKey: ["me", "wins", page],
    queryFn: () => bidderApi.myWins({ page, page_size: 8 }),
  });
  const data = query.data;

  return (
    <div className="space-y-6">
      <div>
        <p className="text-[11px] font-semibold tracking-[0.18em] text-primary uppercase">Results</p>
        <h1 className="mt-1 text-2xl font-bold text-ink sm:text-3xl">Won auctions</h1>
        <p className="mt-1 text-sm text-muted">Auctions where your bid was the highest qualifying bid at closing.</p>
      </div>

      {query.isLoading ? (
        <div className="space-y-4">
          {Array.from({ length: 2 }).map((_, index) => (
            <LoadingSkeleton key={index} className="h-44 w-full" />
          ))}
        </div>
      ) : query.isError ? (
        <ErrorState title="Couldn't load your wins" message={errorMessage(query.error)} onRetry={() => query.refetch()} />
      ) : data && data.results.length === 0 ? (
        <EmptyState
          icon={<Trophy className="h-5 w-5" />}
          title="No won auctions yet"
          description="When you win an auction, the result and next steps will appear here."
          action={
            <Link to="/auctions/live" className="inline-flex h-11 items-center rounded-xl bg-primary px-5 text-sm font-semibold text-[#04130d] hover:bg-primary-hover">
              Browse live auctions
            </Link>
          }
        />
      ) : data ? (
        <>
          <div className="space-y-4">
            {data.results.map((win) => (
              <article key={win.id} className="card-surface overflow-hidden">
                <div className="flex flex-col sm:flex-row">
                  <Link to={`/auctions/${win.auction_id}`} className="block h-44 w-full shrink-0 overflow-hidden bg-black/40 sm:h-auto sm:w-64">
                    {win.auction.vehicle.primary_image ? (
                      <img src={win.auction.vehicle.primary_image} alt={win.auction.vehicle.title} className="h-full w-full object-cover" loading="lazy" />
                    ) : null}
                  </Link>
                  <div className="flex-1 p-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Badge tone="success">Won · {win.result_status_display}</Badge>
                      <span className="text-xs text-muted">Finalized {formatDateTime(win.finalized_at)}</span>
                    </div>
                    <h2 className="mt-2 text-lg font-semibold text-ink">
                      <Link to={`/auctions/${win.auction_id}`} className="hover:text-primary">
                        {win.auction.title}
                      </Link>
                    </h2>
                    <p className="mt-0.5 text-sm text-muted">{win.auction.vehicle.title}</p>

                    <div className="mt-4 grid gap-3 sm:grid-cols-2">
                      <div className="rounded-xl border border-primary/30 bg-primary/[0.07] p-3">
                        <p className="text-[11px] font-semibold tracking-wider text-primary/80 uppercase">Winning amount</p>
                        <p className="mt-1 text-2xl font-extrabold text-ink tabular-nums">{formatMoney(win.final_amount, win.auction.currency)}</p>
                      </div>
                      <div className="rounded-xl border border-border p-3">
                        <p className="text-[11px] font-semibold tracking-wider text-muted uppercase">Auction completed</p>
                        <p className="mt-1 text-sm font-semibold text-ink">{formatDateTime(win.auction.closed_at)}</p>
                        <p className="mt-0.5 text-xs text-muted">{win.auction.vehicle.location || "Location on file"}</p>
                      </div>
                    </div>

                    <div className="mt-4 rounded-xl border border-border bg-black/20 p-3 text-sm leading-relaxed text-muted">
                      <p className="text-xs font-semibold tracking-wider text-ink uppercase">Next steps</p>
                      <p className="mt-1">{win.next_steps}</p>
                    </div>
                  </div>
                </div>
              </article>
            ))}
          </div>
          <Pagination page={data.page} totalPages={data.total_pages} onPageChange={setPage} />
        </>
      ) : null}
    </div>
  );
}
