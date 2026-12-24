import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { History } from "lucide-react";

import { EmptyState, ErrorState, LoadingSkeleton } from "@/components/ui/States";
import { Pagination } from "@/components/ui/Pagination";
import { biddingApi } from "@/features/bidding/api";
import { errorMessage } from "@/lib/api";
import { formatDateTime, formatMoney } from "@/lib/formatters";

export function BidHistory({
  auctionId,
  currency,
  serverTime,
  refreshToken = 0,
}: {
  auctionId: string;
  currency: string;
  serverTime?: string | null;
  refreshToken?: number;
}) {
  const [page, setPage] = useState(1);
  const query = useQuery({
    queryKey: ["auction-bids", auctionId, page, refreshToken],
    queryFn: () => biddingApi.publicBids(auctionId, { page, page_size: 8 }),
  });

  if (query.isLoading) {
    return (
      <div className="space-y-2" aria-label="Loading bid history">
        {Array.from({ length: 4 }).map((_, index) => (
          <LoadingSkeleton key={index} className="h-12 w-full" />
        ))}
      </div>
    );
  }
  if (query.isError) {
    return <ErrorState title="Couldn't load bid history" message={errorMessage(query.error)} onRetry={() => query.refetch()} />;
  }
  const data = query.data;
  if (!data || data.count === 0) {
    return (
      <EmptyState
        icon={<History className="h-5 w-5" />}
        title="No bids yet"
        description="Accepted bids will appear here in real time as soon as the first bid is placed."
        action={
          serverTime ? (
            <p className="text-xs text-muted">Server time {formatDateTime(serverTime)}</p>
          ) : undefined
        }
      />
    );
  }

  return (
    <div>
      <ol className="divide-y divide-border/70" data-testid="bid-history">
        {data.results.map((bid, index) => (
          <li key={bid.id} className="flex items-center justify-between gap-4 px-1 py-3">
            <div className="flex min-w-0 items-center gap-3">
              <span
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                  page === 1 && index === 0 ? "bg-primary/15 text-primary" : "bg-white/5 text-muted"
                }`}
              >
                {page === 1 && index === 0 ? "★" : "#"}
              </span>
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-ink">{bid.display_name}</p>
                <p className="text-xs text-muted">{formatDateTime(bid.created_at)}</p>
              </div>
            </div>
            <div className="text-right">
              <p className="text-sm font-bold text-ink tabular-nums">{formatMoney(bid.amount, currency)}</p>
              {page === 1 && index === 0 ? <p className="text-[11px] font-semibold tracking-wide text-primary uppercase">Top bid</p> : null}
            </div>
          </li>
        ))}
      </ol>
      <Pagination page={data.page} totalPages={data.total_pages} onPageChange={setPage} className="mt-4" />
    </div>
  );
}
