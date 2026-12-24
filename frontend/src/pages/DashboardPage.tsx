import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { BellRing, CheckCircle2, Eye, Gauge, Gavel, Heart, MailCheck, TrendingUp, Trophy, XCircle } from "lucide-react";
import { Link } from "react-router-dom";

import { Alert, Card, CardHeader } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Checkbox, Field, Input } from "@/components/ui/Field";
import { ErrorState, LoadingSkeleton } from "@/components/ui/States";
import { BIDDER_UI } from "@/config/ui";
import { authApi } from "@/features/auth/api";
import { AUTH_QUERY_KEY, useAuth } from "@/features/auth/AuthProvider";
import { profileSchema, type ProfileValues } from "@/features/auth/schemas";
import { bidderApi } from "@/features/bidder-dashboard/api";
import { errorMessage } from "@/lib/api";
import { cn } from "@/lib/utils";

const STAT_CARDS: { key: keyof import("@/types/api").DashboardSummary; label: string; icon: typeof Gavel; to: string; tone: string }[] = [
  { key: "auctions_joined", label: "Auctions joined", icon: Gavel, to: "/dashboard/auctions", tone: "text-ink" },
  { key: "active_bids", label: "Active bids", icon: TrendingUp, to: "/dashboard/auctions", tone: "text-ink" },
  { key: "currently_leading", label: "Currently leading", icon: CheckCircle2, to: "/dashboard/auctions", tone: "text-primary" },
  { key: "outbid", label: "Outbid auctions", icon: XCircle, to: "/dashboard/auctions", tone: "text-warning" },
  { key: "won", label: "Won auctions", icon: Trophy, to: "/dashboard/won", tone: "text-success" },
  { key: "lost", label: "Lost auctions", icon: Eye, to: "/dashboard/bids", tone: "text-muted" },
];

function ProfilePreferencesCard() {
  const { user, setUser, refreshUser } = useAuth();
  const [saved, setSaved] = useState(false);
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<ProfileValues>({
    resolver: zodResolver(profileSchema),
    defaultValues: {
      full_name: user?.full_name ?? "",
      phone_number: user?.phone_number ?? "",
      notify_outbid: user?.notify_outbid ?? true,
      notify_bid_accepted: user?.notify_bid_accepted ?? true,
      notify_auction_start: user?.notify_auction_start ?? true,
      notify_results: user?.notify_results ?? true,
    },
  });

  useEffect(() => {
    if (user) {
      reset({
        full_name: user.full_name,
        phone_number: user.phone_number,
        notify_outbid: user.notify_outbid,
        notify_bid_accepted: user.notify_bid_accepted,
        notify_auction_start: user.notify_auction_start,
        notify_results: user.notify_results,
      });
    }
  }, [user, reset]);

  const mutation = useMutation({
    mutationFn: (values: ProfileValues) => authApi.updateProfile(values),
    onSuccess: async (updated) => {
      setUser(updated);
      setSaved(true);
      await refreshUser();
    },
  });

  const onSubmit = handleSubmit(async (values) => {
    setSaved(false);
    await mutation.mutateAsync(values).catch(() => undefined);
  });

  return (
    <Card>
      <CardHeader title="Profile & notification preferences" description="Control how we contact you about auctions." />
      <form onSubmit={onSubmit} noValidate className="space-y-4 p-5">
        {mutation.isError ? <Alert tone="danger">{errorMessage(mutation.error)}</Alert> : null}
        {saved && !mutation.isError ? (
          <Alert tone="success">Profile and notification preferences saved.</Alert>
        ) : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name" htmlFor="profile-name" error={errors.full_name?.message}>
            <Input id="profile-name" {...register("full_name")} />
          </Field>
          <Field label="Phone number" htmlFor="profile-phone" error={errors.phone_number?.message}>
            <Input id="profile-phone" {...register("phone_number")} />
          </Field>
        </div>
        <fieldset className="space-y-2.5 rounded-xl border border-border bg-black/20 p-4">
          <legend className="px-1 text-xs font-semibold tracking-wider text-muted uppercase">Email & in-app notifications</legend>
          <Checkbox label="When I am outbid" {...register("notify_outbid")} />
          <Checkbox label="When my bid is accepted" {...register("notify_bid_accepted")} />
          <Checkbox label="Auction starting soon / started" {...register("notify_auction_start")} />
          <Checkbox label="Auction results (won, lost, unsold, cancelled)" {...register("notify_results")} />
        </fieldset>
        <Button type="submit" loading={isSubmitting || mutation.isPending}>
          Save preferences
        </Button>
      </form>
    </Card>
  );
}

export function DashboardPage() {
  const { user } = useAuth();
  const summaryQuery = useQuery({ queryKey: ["me", "dashboard"], queryFn: bidderApi.summary });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold tracking-[0.18em] text-primary uppercase">Bidder dashboard</p>
          <h1 className="mt-1 text-2xl font-bold text-ink sm:text-3xl">Welcome back, {user?.full_name?.split(" ")[0] ?? "bidder"}</h1>
          <p className="mt-1 text-sm text-muted">Live overview of your auctions, bids and results.</p>
        </div>
        <Link to="/auctions/live" className="inline-flex h-10 items-center rounded-[10px] bg-primary px-4 text-sm font-semibold text-[#04130d] hover:bg-primary-hover">
          Find a live auction
        </Link>
      </div>

      {user && (!user.is_email_verified || !user.can_bid) ? (
        <Alert tone={user.can_bid ? "warning" : "danger"} title={user.can_bid ? "Verify your email to bid" : "Your account cannot bid"}>
          {user.can_bid ? (
            <>
              Your account is active but your email is not verified yet.{" "}
              <Link to="/verify-email" className="font-semibold text-primary underline">
                Verify email
              </Link>
            </>
          ) : (
            "Your account is suspended or inactive. Please contact support."
          )}
        </Alert>
      ) : null}

      {summaryQuery.isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, index) => (
            <LoadingSkeleton key={index} className="h-28 w-full" />
          ))}
        </div>
      ) : summaryQuery.isError ? (
        <ErrorState title="Couldn't load your dashboard" message={errorMessage(summaryQuery.error)} onRetry={() => summaryQuery.refetch()} />
      ) : summaryQuery.data ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {STAT_CARDS.map((card) => {
            const Icon = card.icon;
            // When a detail page is hidden in the prototype UI, point the stat card at My Auctions instead.
            const target =
              card.key === "won" && !BIDDER_UI.wonAuctions
                ? "/dashboard/auctions"
                : card.key === "lost" && !BIDDER_UI.bidHistory
                  ? "/dashboard/auctions"
                  : card.to;
            return (
              <Link
                key={card.key}
                to={target}
                className="card-surface group flex items-center justify-between p-5 transition hover:border-primary/50"
              >
                <div>
                  <p className="text-xs font-medium tracking-wider text-muted uppercase">{card.label}</p>
                  <p className={`mt-1.5 text-3xl font-extrabold tabular-nums ${card.tone}`}>{summaryQuery.data[card.key]}</p>
                </div>
                <span className={cn("flex h-11 w-11 items-center justify-center rounded-xl bg-white/5 text-muted transition group-hover:bg-primary/12 group-hover:text-primary")}>
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </span>
              </Link>
            );
          })}
        </div>
      ) : null}

      {BIDDER_UI.dashboardShortcuts ? (
        <div className="grid gap-4 sm:grid-cols-3">
          <Link to="/dashboard/watchlist" className="card-surface flex items-center gap-3 p-4 transition hover:border-primary/50">
            <Heart className="h-5 w-5 text-primary" aria-hidden="true" />
            <div>
              <p className="text-sm font-semibold text-ink">Watchlist</p>
              <p className="text-xs text-muted">{summaryQuery.data?.watchlist_count ?? "—"} saved auctions</p>
            </div>
          </Link>
          <Link to="/dashboard/notifications" className="card-surface flex items-center gap-3 p-4 transition hover:border-primary/50">
            <BellRing className="h-5 w-5 text-primary" aria-hidden="true" />
            <div>
              <p className="text-sm font-semibold text-ink">Notifications</p>
              <p className="text-xs text-muted">{summaryQuery.data?.unread_notifications ?? "—"} unread</p>
            </div>
          </Link>
          <Link to="/dashboard/bids" className="card-surface flex items-center gap-3 p-4 transition hover:border-primary/50">
            <Gauge className="h-5 w-5 text-primary" aria-hidden="true" />
            <div>
              <p className="text-sm font-semibold text-ink">Bid history</p>
              <p className="text-xs text-muted">{summaryQuery.data?.total_bids ?? "—"} total bids</p>
            </div>
          </Link>
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        {BIDDER_UI.profilePreferences ? (
          <ProfilePreferencesCard />
        ) : (
          <Card className="p-5 text-sm text-muted">
            <p className="font-semibold text-ink">How bidding eligibility works</p>
            <p className="mt-2 leading-relaxed">
              Any active account with a verified email can bid automatically — no manual approval. Suspended accounts are
              blocked on every bid and WebSocket connection.
            </p>
          </Card>
        )}
        <div className="space-y-4">
          <Card className="p-5">
            <p className="text-xs font-semibold tracking-wider text-muted uppercase">Account status</p>
            <div className="mt-3 space-y-3 text-sm">
              <div className="flex items-center justify-between gap-3">
                <span className="text-muted">Email</span>
                <span className="truncate font-medium text-ink">{user?.email}</span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-muted">Email verified</span>
                <span className={cn("inline-flex items-center gap-1 font-semibold", user?.is_email_verified ? "text-success" : "text-warning")}>
                  <MailCheck className="h-4 w-4" aria-hidden="true" /> {user?.is_email_verified ? "Verified" : "Not verified"}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-muted">Bidding eligibility</span>
                <span className={cn("font-semibold", user?.can_bid ? "text-success" : "text-warning")}>
                  {user?.can_bid ? "Eligible to bid" : "Not eligible"}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-muted">Member since</span>
                <span className="font-medium text-ink">{user ? new Date(user.date_joined).toLocaleDateString() : "—"}</span>
              </div>
            </div>
          </Card>
          {BIDDER_UI.profilePreferences ? (
            <Card className="p-5 text-sm text-muted">
              <p className="font-semibold text-ink">How bidding eligibility works</p>
              <p className="mt-2 leading-relaxed">
                Any active account with a verified email can bid automatically — no manual approval. Suspended accounts are
                blocked on every bid and WebSocket connection.
              </p>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export function useInvalidateAuthQuery() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: AUTH_QUERY_KEY });
}
