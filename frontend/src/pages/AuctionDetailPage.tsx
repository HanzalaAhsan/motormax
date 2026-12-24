import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, FileText, Info, MapPin, ShieldCheck, Wrench } from "lucide-react";
import { Link, useParams } from "react-router-dom";

import { Alert } from "@/components/ui/Card";
import { EmptyState, ErrorState, PageLoading } from "@/components/ui/States";
import { auctionsApi } from "@/features/auctions/api";
import { AuctionStatusBadge } from "@/features/auctions/components/AuctionStatusBadge";
import { VehicleGallery } from "@/features/auctions/components/VehicleGallery";
import { VehicleSpecifications } from "@/features/auctions/components/VehicleSpecifications";
import { useAuth } from "@/features/auth/AuthProvider";
import { bidderApi } from "@/features/bidder-dashboard/api";
import { biddingApi } from "@/features/bidding/api";
import { BidHistory } from "@/features/bidding/components/BidHistory";
import { BidPanel } from "@/features/bidding/components/BidPanel";
import { useAuctionSocket } from "@/hooks/useAuctionSocket";
import { errorMessage, isApiError } from "@/lib/api";
import { formatDateTime, formatMileage, formatMoney } from "@/lib/formatters";
import type { Auction, AuctionSocketEvent, BidPlaceResponse } from "@/types/api";

function mapStateToAuction(old: Auction, state: BidPlaceResponse["auction"]): Auction {
  return {
    ...old,
    status: state.status,
    current_price: state.current_price,
    minimum_next_bid: state.minimum_next_bid,
    minimum_increment: state.minimum_increment,
    has_bids: state.has_bids,
    bids_count: state.bids_count,
    effective_end_at: state.ends_at,
    extension_count: state.extension_count,
    anti_sniping_enabled: state.anti_sniping_enabled,
    extension_seconds: state.extension_seconds,
    maximum_extensions: state.maximum_extensions,
    start_at: state.start_at,
    closed_at: state.closed_at,
    participants_count: state.participants_count ?? old.participants_count,
    server_time: state.server_time,
  };
}

export function AuctionDetailPage() {
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const { user, isAuthenticated, canBid } = useAuth();
  const [wsServerTime, setWsServerTime] = useState<string | null>(null);
  const [refreshToken, setRefreshToken] = useState(0);
  const [liveNotice, setLiveNotice] = useState<string | null>(null);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const joinedRef = useRef<string | null>(null);

  const auctionQuery = useQuery({
    queryKey: ["auction", id],
    queryFn: () => auctionsApi.get(id as string),
    enabled: Boolean(id),
  });
  const auction = auctionQuery.data;

  const socket = useAuctionSocket(id, {
    enabled: Boolean(id) && Boolean(auction),
    onEvent: useCallback(
      (event: AuctionSocketEvent) => {
        if (!id) return;
        if ("server_time" in event && event.server_time) setWsServerTime(event.server_time);
        const patchAuction = (patch: (old: Auction) => Auction) => {
          queryClient.setQueryData<Auction>(["auction", id], (old) => (old ? patch(old) : old));
        };
        const invalidateAll = () => {
          queryClient.invalidateQueries({ queryKey: ["auction", id] });
          queryClient.invalidateQueries({ queryKey: ["auction-bids", id] });
          queryClient.invalidateQueries({ queryKey: ["my-auction-bids", id] });
        };
        switch (event.type) {
          case "AUCTION_STATE":
            patchAuction((old) => mapStateToAuction(old, event));
            if (["COMPLETED", "UNSOLD", "CANCELLED"].includes(event.status)) invalidateAll();
            break;
          case "BID_ACCEPTED":
            patchAuction((old) => ({
              ...old,
              current_price: event.current_price,
              minimum_next_bid: event.minimum_next_bid,
              bids_count: event.bids_count,
              has_bids: true,
              effective_end_at: event.ends_at,
              server_time: event.server_time,
            }));
            setRefreshToken((value) => value + 1);
            queryClient.invalidateQueries({ queryKey: ["auction-bids", id] });
            queryClient.invalidateQueries({ queryKey: ["my-auction-bids", id] });
            queryClient.invalidateQueries({ queryKey: ["notifications"] });
            break;
          case "AUCTION_EXTENDED":
            patchAuction((old) => ({
              ...old,
              effective_end_at: event.ends_at,
              extension_count: event.extension_count,
            }));
            setLiveNotice(`Auction extended by ${event.extension_seconds}s — new end ${formatDateTime(event.ends_at)}.`);
            break;
          case "AUCTION_STARTED":
            setLiveNotice("Bidding is now open for this auction.");
            invalidateAll();
            break;
          case "AUCTION_ENDED":
          case "AUCTION_CANCELLED":
            setLiveNotice(event.type === "AUCTION_CANCELLED" ? "This auction was cancelled." : "This auction has ended.");
            invalidateAll();
            queryClient.invalidateQueries({ queryKey: ["notifications"] });
            break;
          case "OUTBID_NOTIFICATION":
            setLiveNotice("You have been outbid. Place a higher bid to regain the lead.");
            queryClient.invalidateQueries({ queryKey: ["my-auction-bids", id] });
            queryClient.invalidateQueries({ queryKey: ["notifications"] });
            break;
          case "NOTIFICATION":
          case "BID_REJECTED":
            queryClient.invalidateQueries({ queryKey: ["notifications"] });
            break;
          default:
            break;
        }
      },
      [id, queryClient],
    ),
    onReconnect: useCallback(() => {
      if (!id) return;
      queryClient.invalidateQueries({ queryKey: ["auction", id] });
      queryClient.invalidateQueries({ queryKey: ["auction-bids", id] });
      queryClient.invalidateQueries({ queryKey: ["my-auction-bids", id] });
    }, [id, queryClient]),
  });

  // Keep the bid control locked while the socket is unhealthy.
  useEffect(() => {
    if (socket.status !== "connected") {
      const timer = setInterval(() => setNowTick(Date.now()), 1_000);
      return () => clearInterval(timer);
    }
    return undefined;
  }, [socket.status]);

  const myBidsQuery = useQuery({
    queryKey: ["my-auction-bids", id, user?.id],
    queryFn: () => bidderApi.myBids({ auction: id as string, page_size: 5 }),
    enabled: Boolean(isAuthenticated && id && auction && auction.status === "LIVE"),
    refetchInterval: 30_000,
  });

  const myStatus: "LEADING" | "OUTBID" | null = useMemo(() => {
    if (!auction || !isAuthenticated || auction.status !== "LIVE") return null;
    const bids = myBidsQuery.data?.results ?? [];
    if (bids.some((bid) => bid.bid_status === "LEADING")) return "LEADING";
    if (bids.length > 0) return "OUTBID";
    return null;
  }, [auction, isAuthenticated, myBidsQuery.data]);

  // Join the auction room (optional tracking action) once per auction.
  useEffect(() => {
    if (!id || !auction || !isAuthenticated) return;
    if (!["LIVE", "UPCOMING"].includes(auction.status)) return;
    if (joinedRef.current === id) return;
    joinedRef.current = id;
    auctionsApi.join(id).catch(() => {
      joinedRef.current = null;
    });
  }, [id, auction, isAuthenticated]);

  const handlePlaceBid = useCallback(
    async (amount: string, idempotencyKey: string): Promise<BidPlaceResponse> => {
      const response = await biddingApi.placeBid(id as string, amount, idempotencyKey);
      queryClient.setQueryData<Auction>(["auction", id], (old) => (old ? mapStateToAuction(old, response.auction) : old));
      setWsServerTime(response.auction.server_time);
      setRefreshToken((value) => value + 1);
      queryClient.invalidateQueries({ queryKey: ["auction-bids", id] });
      queryClient.invalidateQueries({ queryKey: ["my-auction-bids", id] });
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
      queryClient.invalidateQueries({ queryKey: ["me"] });
      return response;
    },
    [id, queryClient],
  );

  if (auctionQuery.isLoading) return <PageLoading label="Loading auction…" />;

  if (auctionQuery.isError) {
    if (isApiError(auctionQuery.error) && auctionQuery.error.status === 404) {
      return (
        <div className="container-page py-20">
          <EmptyState
            title="Auction not found"
            description="This auction does not exist or is not publicly visible."
            action={
              <Link to="/auctions/live" className="text-sm font-semibold text-primary hover:underline">
                Browse live auctions
              </Link>
            }
          />
        </div>
      );
    }
    return (
      <div className="container-page py-20">
        <ErrorState title="Couldn't load this auction" message={errorMessage(auctionQuery.error)} onRetry={() => auctionQuery.refetch()} />
      </div>
    );
  }

  if (!auction) return null;

  const serverTime = wsServerTime ?? auction.server_time;
  const isLive = auction.status === "LIVE";
  const isUpcoming = auction.status === "UPCOMING";
  const endedByClock = isLive && Date.parse(auction.effective_end_at) <= nowTick + socket.offsetMs && socket.status !== "connected";

  return (
    <div className="container-page py-6 sm:py-10">
      <Link to="/auctions/live" className="inline-flex items-center gap-1.5 text-sm font-medium text-muted transition hover:text-primary">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to auctions
      </Link>

      <div className="mt-4 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <AuctionStatusBadge status={auction.status} />
            {auction.is_featured ? (
              <span className="rounded-full border border-white/15 bg-white/5 px-2.5 py-0.5 text-[11px] font-semibold tracking-wide text-muted uppercase">
                Featured lot
              </span>
            ) : null}
            {isLive ? <span className="text-xs text-muted">Live auction room</span> : null}
          </div>
          <h1 className="mt-2 text-2xl font-extrabold text-ink sm:text-3xl lg:text-4xl">{auction.title}</h1>
          <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
            <span>{auction.vehicle.year}</span>
            <span aria-hidden="true">·</span>
            <span>{formatMileage(auction.vehicle.mileage)}</span>
            {auction.vehicle.location ? (
              <>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5" aria-hidden="true" /> {auction.vehicle.location}
                </span>
              </>
            ) : null}
            <span aria-hidden="true">·</span>
            <span>
              {auction.has_bids
                ? `Current bid ${formatMoney(auction.current_price, auction.currency)}`
                : `Starting price ${formatMoney(auction.starting_price, auction.currency)}`}
            </span>
          </p>
        </div>
      </div>

      {liveNotice ? (
        <Alert tone={liveNotice.includes("outbid") ? "warning" : "info"} className="mt-5" title={liveNotice}>
          <button type="button" className="text-xs font-semibold text-primary hover:underline" onClick={() => setLiveNotice(null)}>
            Dismiss
          </button>
        </Alert>
      ) : null}
      {endedByClock ? (
        <Alert tone="info" className="mt-5">
          The countdown has reached zero while the live connection is restoring. The server is finalizing this auction —
          the page will update once the result is confirmed.
        </Alert>
      ) : null}

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start">
        <aside className="order-first lg:sticky lg:top-24 lg:order-last">
          <BidPanel
            auction={auction}
            serverTime={serverTime}
            socketStatus={socket.status}
            reconnectAttempt={socket.reconnectAttempt}
            isAuthenticated={isAuthenticated}
            isEmailVerified={Boolean(user?.is_email_verified)}
            canBid={canBid}
            myStatus={myStatus}
            onPlaceBid={handlePlaceBid}
            onBidAccepted={() => undefined}
          />
        </aside>

        <div className="min-w-0 space-y-6">
          <VehicleGallery images={auction.vehicle.images ?? []} title={auction.title} />

          <section className="card-surface p-5 sm:p-6" aria-labelledby="vehicle-details-heading">
            <h2 id="vehicle-details-heading" className="flex items-center gap-2 text-lg font-semibold text-ink">
              <FileText className="h-5 w-5 text-primary" aria-hidden="true" /> Vehicle overview
            </h2>
            <p className="mt-3 text-sm leading-relaxed whitespace-pre-line text-muted">
              {auction.vehicle.description || "No description was provided for this vehicle."}
            </p>
            {auction.vehicle.condition_notes ? (
              <div className="mt-4 rounded-xl border border-border bg-black/20 p-4">
                <p className="flex items-center gap-2 text-xs font-semibold tracking-wider text-muted uppercase">
                  <Wrench className="h-3.5 w-3.5" aria-hidden="true" /> Condition notes
                </p>
                <p className="mt-1.5 text-sm leading-relaxed text-ink">{auction.vehicle.condition_notes}</p>
              </div>
            ) : null}
          </section>

          <section className="card-surface p-5 sm:p-6" aria-labelledby="specs-heading">
            <h2 id="specs-heading" className="text-lg font-semibold text-ink">
              Specifications
            </h2>
            <div className="mt-4">
              <VehicleSpecifications vehicle={auction.vehicle} />
            </div>
          </section>

          <section className="card-surface p-5 sm:p-6" aria-labelledby="terms-heading">
            <h2 id="terms-heading" className="flex items-center gap-2 text-lg font-semibold text-ink">
              <ShieldCheck className="h-5 w-5 text-primary" aria-hidden="true" /> Auction terms
            </h2>
            <ul className="mt-3 space-y-2.5 text-sm leading-relaxed text-muted">
              <li className="flex gap-2">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                <span>
                  Bids are binding offers to purchase. Currency is <strong className="text-ink">{auction.currency}</strong> and the
                  minimum increment is <strong className="text-ink">{formatMoney(auction.minimum_increment, auction.currency)}</strong>.
                </span>
              </li>
              <li className="flex gap-2">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                <span>
                  {auction.anti_sniping_enabled
                    ? `Anti-sniping: a bid accepted in the final ${auction.extension_seconds} seconds extends the auction by ${auction.extension_seconds} seconds${
                        auction.maximum_extensions !== null ? `, up to ${auction.maximum_extensions} extensions` : ""
                      }.`
                    : "This auction closes at the scheduled end time without anti-sniping extensions."}
                </span>
              </li>
              <li className="flex gap-2">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                <span>
                  {auction.has_reserve
                    ? "This auction has a reserve price. If the reserve is not met, the auction ends without a sale and no bidder is declared the winner."
                    : "There is no reserve price. The highest accepted bid at closing wins, provided a valid bid exists."}
                </span>
              </li>
              <li className="flex gap-2">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                <span>
                  A winning bid may be subject to separate sale confirmation and settlement. No payment is collected on this platform.
                  Terms version {auction.terms_version ?? "v1"}.
                </span>
              </li>
              {isUpcoming ? (
                <li className="flex gap-2">
                  <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                  <span>
                    Bidding opens {formatDateTime(auction.start_at)} UTC and bidding is not permitted before the server-side start time.
                  </span>
                </li>
              ) : null}
            </ul>
          </section>

          <section className="card-surface p-5 sm:p-6" aria-labelledby="activity-heading">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="activity-heading" className="text-lg font-semibold text-ink">
                Bid activity
              </h2>
              <p className="text-xs text-muted">
                {auction.bids_count} accepted {auction.bids_count === 1 ? "bid" : "bids"} ·{" "}
                {auction.participants_count !== null ? `${auction.participants_count} watching` : "public feed"}
              </p>
            </div>
            <p className="mt-1 text-xs text-muted">Bidder identities are masked. Only accepted bids appear here.</p>
            <div className="mt-4">
              <BidHistory
                auctionId={auction.id}
                currency={auction.currency}
                serverTime={serverTime}
                refreshToken={refreshToken}
              />
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
