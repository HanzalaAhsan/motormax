import { useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { ArrowRight, CheckCircle2, Gavel, Lock, Minus, Plus, ShieldCheck, Timer, TriangleAlert } from "lucide-react";
import { Link, useLocation } from "react-router-dom";

import { Alert } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Field";
import { BIDDER_UI } from "@/config/ui";
import { CountdownTimer } from "@/features/auctions/components/CountdownTimer";
import { ConnectionIndicator } from "@/features/bidding/components/ConnectionIndicator";
import { WatchlistButton } from "@/features/watchlist/WatchlistButton";
import type { SocketStatus } from "@/hooks/useAuctionSocket";
import { errorMessage, isApiError } from "@/lib/api";
import { formatDateTime, formatMoney, RESULT_STATUS_LABELS } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import type { Auction, BidPlaceResponse } from "@/types/api";

/** Parse a money string into integer paisa/cents without floating point arithmetic. */
export function moneyToCents(value: string): bigint | null {
  const trimmed = value.trim();
  if (!/^\d{1,12}(\.\d{1,2})?$/.test(trimmed)) return null;
  const [whole, fraction = ""] = trimmed.split(".");
  return BigInt(whole) * 100n + BigInt((fraction + "00").slice(0, 2));
}

export function centsToMoney(cents: bigint): string {
  const whole = cents / 100n;
  const fraction = (cents % 100n).toString().padStart(2, "0");
  return `${whole.toString()}.${fraction}`;
}

function buildBidSchema(minimumNextBid: string, increment: string) {
  const minimumCents = moneyToCents(minimumNextBid);
  return z.object({
    amount: z
      .string()
      .trim()
      .min(1, "Enter a bid amount")
      .refine((value) => moneyToCents(value) !== null, "Enter a positive amount with up to 2 decimals")
      .refine((value) => {
        const cents = moneyToCents(value);
        return cents !== null && cents > 0n;
      }, "Bid amount must be greater than zero")
      .refine(
        (value) => {
          const cents = moneyToCents(value);
          return cents !== null && minimumCents !== null && cents >= minimumCents;
        },
        `Your bid must be at least ${minimumNextBid} (increment ${increment})`,
      ),
  });
}

type BidFormValues = { amount: string };

export interface BidPanelProps {
  auction: Auction;
  serverTime?: string | null;
  socketStatus: SocketStatus;
  reconnectAttempt?: number;
  isAuthenticated: boolean;
  isEmailVerified: boolean;
  canBid: boolean;
  myStatus?: "LEADING" | "OUTBID" | null;
  onPlaceBid: (amount: string, idempotencyKey: string) => Promise<BidPlaceResponse>;
  onBidAccepted?: (response: BidPlaceResponse) => void;
  onBidRejected?: (error: unknown) => void;
}

export function BidPanel({
  auction,
  serverTime,
  socketStatus,
  reconnectAttempt = 0,
  isAuthenticated,
  isEmailVerified,
  canBid,
  myStatus,
  onPlaceBid,
  onBidAccepted,
  onBidRejected,
}: BidPanelProps) {
  const location = useLocation();
  const [serverError, setServerError] = useState<string | null>(null);
  const [serverErrorCode, setServerErrorCode] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [pendingAttempt, setPendingAttempt] = useState<{ amount: string; key: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [liveMinBid, setLiveMinBid] = useState(auction.minimum_next_bid);
  const [liveCurrentPrice, setLiveCurrentPrice] = useState(auction.current_price);
  const [liveIncrement, setLiveIncrement] = useState(auction.minimum_increment);

  useEffect(() => {
    setLiveMinBid(auction.minimum_next_bid);
    setLiveCurrentPrice(auction.current_price);
    setLiveIncrement(auction.minimum_increment);
  }, [auction.minimum_next_bid, auction.current_price, auction.minimum_increment]);

  const schema = useMemo(() => buildBidSchema(liveMinBid, liveIncrement), [liveMinBid, liveIncrement]);
  const {
    register,
    handleSubmit,
    setValue,
    reset,
    formState: { errors },
    setError,
  } = useForm<BidFormValues>({
    resolver: zodResolver(schema),
    defaultValues: { amount: liveMinBid },
    mode: "onSubmit",
  });

  useEffect(() => {
    reset({ amount: liveMinBid });
  }, [liveMinBid, reset]);

  const adjustAmount = (steps: number) => {
    const current = moneyToCents(liveMinBid) ?? 0n;
    const increment = moneyToCents(liveIncrement) ?? 0n;
    const next = current + increment * BigInt(steps);
    if (next > 0n) setValue("amount", centsToMoney(next), { shouldValidate: true });
  };

  const isLive = auction.status === "LIVE";
  const isUpcoming = auction.status === "UPCOMING";
  const ended = ["COMPLETED", "UNSOLD", "CANCELLED"].includes(auction.status);
  const connectionSafe = socketStatus === "connected";

  const onSubmit = handleSubmit(async (values) => {
    setServerError(null);
    setServerErrorCode(null);
    setSuccessMessage(null);
    const amount = values.amount.trim();
    let key: string;
    if (pendingAttempt && pendingAttempt.amount === amount) {
      key = pendingAttempt.key;
    } else {
      key = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      setPendingAttempt({ amount, key });
    }
    setSubmitting(true);
    try {
      const response = await onPlaceBid(amount, key);
      setPendingAttempt(null);
      setLiveMinBid(response.auction.minimum_next_bid);
      setLiveCurrentPrice(response.auction.current_price);
      setSuccessMessage(
        response.idempotent_replay
          ? "Your earlier bid was already accepted — no duplicate bid was placed."
          : response.extended
            ? "Bid accepted. The auction was extended by anti-sniping rules."
            : "Bid accepted. You are now the highest bidder.",
      );
      onBidAccepted?.(response);
    } catch (error) {
      if (!isApiError(error) || error.status === 0 || error.status >= 500) {
        // Keep the same idempotency key so a retry cannot create a duplicate bid.
      } else {
        setPendingAttempt(null);
      }
      if (isApiError(error) && error.code === "BID_TOO_LOW") {
        const nextMin = error.details.minimum_next_bid;
        if (typeof nextMin === "string") {
          setLiveMinBid(nextMin);
          reset({ amount: nextMin });
        }
        setError("amount", { message: error.message });
      }
      setServerError(errorMessage(error));
      setServerErrorCode(isApiError(error) ? error.code : null);
      onBidRejected?.(error);
    } finally {
      setSubmitting(false);
    }
  });

  return (
    <div className="card-surface overflow-hidden">
      <div className="border-b border-border bg-black/20 px-5 py-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] font-semibold tracking-wider text-muted uppercase">Live auction panel</p>
          <ConnectionIndicator status={socketStatus} reconnectAttempt={reconnectAttempt} />
        </div>
      </div>

      <div className="space-y-5 p-5">
        {ended ? (
          <div className="space-y-3">
            <div className="rounded-xl border border-border bg-black/25 p-4">
              <p className="text-[11px] font-semibold tracking-wider text-muted uppercase">Auction ended</p>
              <p className="mt-1 text-xl font-bold text-ink">
                {auction.result
                  ? RESULT_STATUS_LABELS[auction.result.result_status]
                  : auction.status === "CANCELLED"
                    ? "Cancelled"
                    : "Finished"}
              </p>
              {auction.result?.result_status === "SOLD" ? (
                <p className="mt-2 text-sm text-muted">
                  Winning bid{" "}
                  <span className="font-semibold text-ink tabular-nums">
                    {formatMoney(auction.result.final_amount, auction.currency)}
                  </span>
                </p>
              ) : (
                <p className="mt-2 text-sm text-muted">
                  {auction.result?.finalization_reason || "No qualifying sale was recorded for this auction."}
                </p>
              )}
              {auction.closed_at ? <p className="mt-1 text-xs text-muted">Closed {formatDateTime(auction.closed_at)}</p> : null}
            </div>
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div className="rounded-xl border border-border p-3">
                <p className="text-[11px] tracking-wider text-muted uppercase">Starting price</p>
                <p className="mt-1 font-semibold tabular-nums">{formatMoney(auction.starting_price, auction.currency)}</p>
              </div>
              <div className="rounded-xl border border-border p-3">
                <p className="text-[11px] tracking-wider text-muted uppercase">Total bids</p>
                <p className="mt-1 font-semibold tabular-nums">{auction.bids_count}</p>
              </div>
            </div>
            {myStatus === "LEADING" || myStatus === "OUTBID" ? (
              <Alert tone="info">
                Check{" "}
                {BIDDER_UI.wonAuctions ? (
                  <>
                    <Link to="/dashboard/won" className="font-semibold text-primary hover:underline">Won auctions</Link> and{" "}
                  </>
                ) : null}
                {BIDDER_UI.notificationsPage ? (
                  <Link to="/dashboard/notifications" className="font-semibold text-primary hover:underline">notifications</Link>
                ) : null}{" "}
                for the official result.
              </Alert>
            ) : null}
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl border border-border bg-black/25 p-3">
                <p className="text-[11px] font-medium tracking-wider text-muted uppercase">
                  {auction.has_bids ? "Current highest bid" : "Starting price"}
                </p>
                <p data-testid="current-price" className="mt-1 text-xl font-bold text-ink tabular-nums sm:text-2xl">
                  {formatMoney(liveCurrentPrice, auction.currency)}
                </p>
                <p className="mt-0.5 text-xs text-muted">
                  {auction.bids_count} {auction.bids_count === 1 ? "bid" : "bids"}
                </p>
              </div>
              <div className="rounded-xl border border-primary/25 bg-primary/[0.06] p-3">
                <p className="text-[11px] font-medium tracking-wider text-primary/80 uppercase">Minimum next bid</p>
                <p data-testid="minimum-next-bid" className="mt-1 text-xl font-bold text-primary tabular-nums sm:text-2xl">
                  {formatMoney(liveMinBid, auction.currency)}
                </p>
                <p className="mt-0.5 text-xs text-muted">Increment {formatMoney(liveIncrement, auction.currency)}</p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-black/25 px-4 py-3">
              <div>
                <p className="text-[11px] font-semibold tracking-wider text-muted uppercase">
                  {isUpcoming ? "Auction starts in" : "Time remaining"}
                </p>
                <div className="mt-1.5">
                  {isUpcoming ? (
                    <CountdownTimer
                      target={auction.start_at}
                      serverTime={serverTime ?? auction.server_time}
                      status={auction.status}
                      phase="start"
                      size="md"
                    />
                  ) : (
                    <CountdownTimer
                      target={auction.effective_end_at}
                      serverTime={serverTime ?? auction.server_time}
                      status={auction.status}
                      size="md"
                    />
                  )}
                </div>
              </div>
              <div className="text-right text-xs text-muted">
                {isUpcoming ? (
                  <>
                    <p>Starts {formatDateTime(auction.start_at)}</p>
                    <p className="mt-0.5">{formatDateTime(auction.end_at)}</p>
                  </>
                ) : (
                  <>
                    <p>Ends {formatDateTime(auction.effective_end_at)}</p>
                    {auction.extension_count > 0 ? (
                      <p className="mt-0.5 text-warning">
                        Extended ×{auction.extension_count}
                        {auction.maximum_extensions !== null ? ` of ${auction.maximum_extensions}` : ""}
                      </p>
                    ) : null}
                  </>
                )}
              </div>
            </div>

            {isLive && myStatus === "OUTBID" ? (
              <Alert tone="warning" title="You have been outbid">
                Bid at least <span className="font-semibold">{formatMoney(liveMinBid, auction.currency)}</span> to regain the lead.
              </Alert>
            ) : null}
            {isLive && myStatus === "LEADING" ? (
              <Alert tone="success" title="You are currently the highest bidder" />
            ) : null}

            {isUpcoming ? (
              <div className="space-y-3">
                <p className="text-sm text-muted">
                  Bidding opens at the scheduled start time.
                  {BIDDER_UI.watchlist ? " Add this auction to your watchlist to stay updated." : ""}
                </p>
                {BIDDER_UI.watchlist ? (
                  <WatchlistButton auctionId={auction.id} watchlisted={auction.is_watchlisted} variant="full" className="w-full" />
                ) : null}
                {!isAuthenticated ? (
                  <p className="text-center text-xs text-muted">
                    <Link to={`/login?next=${encodeURIComponent(location.pathname)}`} className="font-semibold text-primary hover:underline">
                      Sign in
                    </Link>{" "}
                    to follow this auction.
                  </p>
                ) : null}
              </div>
            ) : null}

            {isLive ? (
              <>
                {!isAuthenticated ? (
                  <div className="space-y-3 rounded-xl border border-border bg-black/25 p-4 text-center">
                    <Lock className="mx-auto h-5 w-5 text-muted" aria-hidden="true" />
                    <p className="text-sm font-medium text-ink">Sign in to place a bid</p>
                    <p className="text-xs text-muted">
                      Verified accounts can bid instantly — no manual approval required.
                    </p>
                    <div className="flex gap-2">
                      <Link
                        to={`/login?next=${encodeURIComponent(location.pathname)}`}
                        className="inline-flex h-10 flex-1 items-center justify-center rounded-[10px] bg-primary px-4 text-sm font-semibold text-[#04130d] transition hover:bg-primary-hover"
                      >
                        Sign in
                      </Link>
                      <Link
                        to={`/register?next=${encodeURIComponent(location.pathname)}`}
                        className="inline-flex h-10 flex-1 items-center justify-center rounded-[10px] border border-border px-4 text-sm font-semibold text-ink transition hover:border-primary/60"
                      >
                        Register
                      </Link>
                    </div>
                  </div>
                ) : !isEmailVerified ? (
                  <Alert tone="warning" title="Verify your email to bid">
                    We sent a verification link to your inbox.{" "}
                    <Link to="/verify-email" className="font-semibold text-primary hover:underline">
                      Verify or resend email
                    </Link>
                  </Alert>
                ) : !canBid ? (
                  <Alert tone="danger" title="Your account cannot bid">
                    Your account is suspended or inactive. Please contact support.
                  </Alert>
                ) : (
                  <form onSubmit={onSubmit} noValidate className="space-y-3">
                    <Field label="Your bid" htmlFor="bid-amount" error={errors.amount?.message} hint="Server validates every bid against the latest committed state.">
                      <div className="relative">
                        <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm font-semibold text-muted">
                          {auction.currency}
                        </span>
                        <Input
                          id="bid-amount"
                          data-testid="bid-amount"
                          inputMode="decimal"
                          autoComplete="off"
                          aria-invalid={Boolean(errors.amount)}
                          className="h-12 pl-14 text-lg font-semibold tabular-nums"
                          {...register("amount")}
                        />
                      </div>
                    </Field>
                    <div className="flex flex-wrap gap-2">
                      <Button type="button" variant="outline" size="sm" onClick={() => adjustAmount(0)}>
                        <Minus className="h-3.5 w-3.5" /> Min next
                      </Button>
                      <Button type="button" variant="outline" size="sm" onClick={() => adjustAmount(1)}>
                        <Plus className="h-3.5 w-3.5" /> + Increment
                      </Button>
                      <Button type="button" variant="outline" size="sm" onClick={() => adjustAmount(2)}>
                        <Plus className="h-3.5 w-3.5" /> + 2× Increment
                      </Button>
                    </div>

                    {serverError ? (
                      <Alert tone="danger" title="Bid not accepted">
                        {serverError}
                        {serverErrorCode === "BID_TOO_LOW" ? " The minimum next bid has been updated." : ""}
                        {serverErrorCode === "EMAIL_NOT_VERIFIED" ? (
                          <>
                            {" "}
                            <Link to="/verify-email" className="font-semibold text-primary underline">
                              Verify email
                            </Link>
                          </>
                        ) : null}
                      </Alert>
                    ) : null}
                    {successMessage ? (
                      <Alert tone="success" title="Bid accepted">
                        <span className="inline-flex items-center gap-1.5">
                          <CheckCircle2 className="h-4 w-4 text-success" aria-hidden="true" /> {successMessage}
                        </span>
                      </Alert>
                    ) : null}
                    {!connectionSafe ? (
                      <p className="flex items-center gap-1.5 text-xs text-warning">
                        <Timer className="h-3.5 w-3.5" aria-hidden="true" /> Live connection is restoring — bidding is paused to keep your view in sync.
                      </p>
                    ) : null}

                    <Button
                      type="submit"
                      size="lg"
                      className="w-full"
                      data-testid="place-bid-button"
                      disabled={!connectionSafe || submitting}
                      loading={submitting}
                    >
                      <Gavel className="h-4 w-4" aria-hidden="true" /> Place bid
                    </Button>
                    <p className="flex items-center justify-center gap-1.5 text-[11px] text-muted">
                      <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" /> Bids are binding and processed atomically on the server.
                    </p>
                  </form>
                )}
              </>
            ) : null}

            <div className="rounded-xl border border-border bg-black/20 px-4 py-3 text-xs text-muted">
              {auction.anti_sniping_enabled ? (
                <p className="flex items-start gap-2">
                  <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" aria-hidden="true" />
                  <span>
                    Anti-sniping is on: bids in the final {auction.extension_seconds}s extend the auction by{" "}
                    {auction.extension_seconds}s
                    {auction.maximum_extensions !== null ? ` (maximum ${auction.maximum_extensions} extensions)` : ""}.
                  </span>
                </p>
              ) : (
                <p>Auction ends at the scheduled time with no anti-sniping extension.</p>
              )}
              {auction.has_reserve ? <p className="mt-1.5">This auction has a reserve price.</p> : null}
            </div>

            <Button variant="outline" className={cn("w-full")} onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })} type="button">
              Review vehicle details <ArrowRight className="h-4 w-4 rotate-[-90deg]" aria-hidden="true" />
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
