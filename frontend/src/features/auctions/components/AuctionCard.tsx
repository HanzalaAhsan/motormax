import { ArrowRight, Gauge, MapPin } from "lucide-react";
import { Link } from "react-router-dom";

import { BIDDER_UI } from "@/config/ui";
import { AuctionStatusBadge } from "@/features/auctions/components/AuctionStatusBadge";
import { CountdownTimer } from "@/features/auctions/components/CountdownTimer";
import { WatchlistButton } from "@/features/watchlist/WatchlistButton";
import { formatDateTime, formatMileage, formatMoney, RESULT_STATUS_LABELS } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import type { Auction } from "@/types/api";

export function AuctionCard({
  auction,
  variant = "default",
  className,
}: {
  auction: Auction;
  variant?: "default" | "compact" | "past";
  className?: string;
}) {
  const image = auction.vehicle.primary_image;
  const showBid = auction.has_bids;
  const isEnded = ["COMPLETED", "CANCELLED", "UNSOLD"].includes(auction.status);

  return (
    <article
      className={cn(
        "group card-surface relative flex flex-col overflow-hidden transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/45 hover:shadow-[0_18px_40px_-24px_rgba(16,185,129,0.45)]",
        className,
      )}
    >
      <Link to={`/auctions/${auction.id}`} className="relative block aspect-[16/10] overflow-hidden bg-black/40">
        {image ? (
          <img
            src={image}
            alt={auction.vehicle.title}
            loading="lazy"
            className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.04]"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-[radial-gradient(circle_at_30%_20%,rgba(16,185,129,0.16),transparent_60%)] text-sm text-muted">
            No vehicle image
          </div>
        )}
        <div className="absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-3">
          <div className="flex flex-wrap gap-1.5">
            <AuctionStatusBadge status={auction.status} />
            {auction.is_featured ? (
              <span className="rounded-full border border-white/15 bg-black/55 px-2.5 py-0.5 text-[11px] font-semibold tracking-wide text-ink uppercase backdrop-blur">
                Featured
              </span>
            ) : null}
          </div>
          {!isEnded && BIDDER_UI.watchlist ? (
            <WatchlistButton auctionId={auction.id} watchlisted={auction.is_watchlisted} />
          ) : null}
        </div>
        {auction.status === "LIVE" ? (
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/40 to-transparent px-3 pt-8 pb-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold tracking-wider text-white/70 uppercase">Ends in</span>
              <CountdownTimer
                target={auction.effective_end_at}
                serverTime={auction.server_time}
                status={auction.status}
                size="sm"
                className="[&_span]:border-white/15 [&_span]:bg-black/45 [&_span]:text-white"
              />
            </div>
          </div>
        ) : null}
      </Link>

      <div className="flex flex-1 flex-col p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="truncate text-base font-semibold text-ink">
              <Link to={`/auctions/${auction.id}`} className="hover:text-primary">
                {auction.title}
              </Link>
            </h3>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted">
              <span>{auction.vehicle.year}</span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1">
                <Gauge className="h-3 w-3" aria-hidden="true" /> {formatMileage(auction.vehicle.mileage)}
              </span>
              {auction.vehicle.location ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-3 w-3" aria-hidden="true" /> {auction.vehicle.location}
                  </span>
                </>
              ) : null}
            </p>
          </div>
        </div>

        {variant === "past" || isEnded ? (
          <div className="mt-4 grid grid-cols-2 gap-3 border-t border-border pt-3 text-sm">
            <div>
              <p className="text-[11px] font-medium tracking-wider text-muted uppercase">Result</p>
              <p className="mt-1 font-semibold text-ink">
                {auction.result ? RESULT_STATUS_LABELS[auction.result.result_status] : auction.status === "CANCELLED" ? "Cancelled" : "—"}
              </p>
            </div>
            <div className="text-right">
              <p className="text-[11px] font-medium tracking-wider text-muted uppercase">
                {auction.result?.result_status === "SOLD" ? "Final bid" : "Highest bid"}
              </p>
              <p className="mt-1 font-semibold text-ink tabular-nums">
                {auction.result?.result_status === "SOLD"
                  ? formatMoney(auction.result.final_amount, auction.currency)
                  : showBid
                    ? formatMoney(auction.current_price, auction.currency)
                    : "No qualifying sale"}
              </p>
            </div>
          </div>
        ) : (
          <div className="mt-4 flex items-end justify-between gap-3 border-t border-border pt-3">
            <div>
              <p className="text-[11px] font-medium tracking-wider text-muted uppercase">
                {showBid ? "Current bid" : "Starting price"}
              </p>
              <p className="mt-0.5 text-xl font-bold text-ink tabular-nums">
                {formatMoney(showBid ? auction.current_price : auction.starting_price, auction.currency)}
              </p>
              <p className="mt-0.5 text-xs text-muted">
                {auction.bids_count > 0 ? `${auction.bids_count} ${auction.bids_count === 1 ? "bid" : "bids"}` : "No bids yet"}
              </p>
            </div>
            <Link
              to={`/auctions/${auction.id}`}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-surface-elevated px-3 text-xs font-semibold text-ink transition hover:border-primary/60 hover:text-primary"
            >
              View auction <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>
        )}

        {auction.status === "UPCOMING" ? (
          <div className="mt-3 flex items-center justify-between rounded-lg bg-black/25 px-3 py-2 text-xs">
            <span className="text-muted">Starts {formatDateTime(auction.start_at)}</span>
            <CountdownTimer target={auction.start_at} serverTime={auction.server_time} status={auction.status} phase="start" size="sm" />
          </div>
        ) : null}

        {isEnded && auction.closed_at ? (
          <p className="mt-3 text-xs text-muted">Completed {formatDateTime(auction.closed_at)}</p>
        ) : null}
      </div>
    </article>
  );
}
