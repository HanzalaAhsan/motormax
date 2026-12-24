import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Heart } from "lucide-react";
import { Link } from "react-router-dom";

import { Pagination } from "@/components/ui/Pagination";
import { CardGridSkeleton, EmptyState, ErrorState } from "@/components/ui/States";
import { AuctionCard } from "@/features/auctions/components/AuctionCard";
import { watchlistApi } from "@/features/watchlist/api";
import { errorMessage } from "@/lib/api";

export function WatchlistPage() {
  const [page, setPage] = useState(1);
  const query = useQuery({
    queryKey: ["watchlist", page],
    queryFn: () => watchlistApi.list({ page, page_size: 9 }),
  });
  const data = query.data;

  return (
    <div className="space-y-6">
      <div>
        <p className="text-[11px] font-semibold tracking-[0.18em] text-primary uppercase">Saved lots</p>
        <h1 className="mt-1 text-2xl font-bold text-ink sm:text-3xl">Watchlist</h1>
        <p className="mt-1 text-sm text-muted">
          Saved auctions for quick access. A watchlist entry is not a bid and does not reserve a vehicle.
        </p>
      </div>

      {query.isLoading ? (
        <CardGridSkeleton count={3} />
      ) : query.isError ? (
        <ErrorState title="Couldn't load your watchlist" message={errorMessage(query.error)} onRetry={() => query.refetch()} />
      ) : data && data.results.length === 0 ? (
        <EmptyState
          icon={<Heart className="h-5 w-5" />}
          title="Your watchlist is empty"
          description="Tap the heart on any live or upcoming auction to save it here."
          action={
            <Link to="/auctions/live" className="inline-flex h-11 items-center rounded-xl bg-primary px-5 text-sm font-semibold text-[#04130d] hover:bg-primary-hover">
              Browse live auctions
            </Link>
          }
        />
      ) : data ? (
        <>
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {data.results.map((auction) => (
              <AuctionCard key={auction.id} auction={{ ...auction, is_watchlisted: true }} />
            ))}
          </div>
          <Pagination page={data.page} totalPages={data.total_pages} onPageChange={setPage} />
        </>
      ) : null}
    </div>
  );
}
