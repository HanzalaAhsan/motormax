import { useQuery } from "@tanstack/react-query";
import { ArrowRight, BadgeCheck, Gavel, Radio, ShieldCheck, Timer, Trophy, UserPlus, Search } from "lucide-react";
import { Link } from "react-router-dom";

import { AuctionCard } from "@/features/auctions/components/AuctionCard";
import { auctionsApi } from "@/features/auctions/api";
import { CardGridSkeleton, EmptyState, ErrorState } from "@/components/ui/States";
import { errorMessage } from "@/lib/api";
import type { Auction } from "@/types/api";

function SectionHeader({ eyebrow, title, description, to, linkLabel }: { eyebrow: string; title: string; description?: string; to: string; linkLabel: string }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <p className="text-[11px] font-semibold tracking-[0.18em] text-primary uppercase">{eyebrow}</p>
        <h2 className="mt-1 text-2xl font-bold text-ink sm:text-3xl">{title}</h2>
        {description ? <p className="mt-1.5 max-w-2xl text-sm text-muted">{description}</p> : null}
      </div>
      <Link to={to} className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:text-primary-hover">
        {linkLabel} <ArrowRight className="h-4 w-4" aria-hidden="true" />
      </Link>
    </div>
  );
}

interface AuctionSectionQuery {
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  data?: { results: Auction[] };
  refetch: () => unknown;
}

function AuctionSection({ query, emptyTitle, emptyDescription }: { query: AuctionSectionQuery; emptyTitle: string; emptyDescription: string }) {
  if (query.isLoading) return <CardGridSkeleton count={3} />;
  if (query.isError) {
    return <ErrorState title="Couldn't load auctions" message={errorMessage(query.error)} onRetry={() => query.refetch()} />;
  }
  const auctions = query.data?.results ?? [];
  if (auctions.length === 0) {
    return <EmptyState title={emptyTitle} description={emptyDescription} className="bg-surface/40" />;
  }
  return (
    <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
      {auctions.map((auction) => (
        <AuctionCard key={auction.id} auction={auction} />
      ))}
    </div>
  );
}

export function LandingPage() {
  const featuredQuery = useQuery({
    queryKey: ["auction-lists", "featured", "home"],
    queryFn: () => auctionsApi.listFeatured({ page_size: 6 }),
  });
  const upcomingQuery = useQuery({
    queryKey: ["auction-lists", "upcoming", "home"],
    queryFn: () => auctionsApi.listUpcoming({ page_size: 3, ordering: "starting_soon" }),
  });
  const pastQuery = useQuery({
    queryKey: ["auction-lists", "past", "home"],
    queryFn: () => auctionsApi.listPast({ page_size: 3, ordering: "recently_ended" }),
  });
  const liveQuery = useQuery({
    queryKey: ["auction-lists", "live", "count"],
    queryFn: () => auctionsApi.listLive({ page_size: 1 }),
  });
  const upcomingCountQuery = useQuery({
    queryKey: ["auction-lists", "upcoming", "count"],
    queryFn: () => auctionsApi.listUpcoming({ page_size: 1 }),
  });

  const liveCount = liveQuery.data?.count;
  const upcomingCount = upcomingCountQuery.data?.count;

  return (
    <div>
      {/* Hero */}
      <section className="relative overflow-hidden border-b border-border">
        <div
          className="absolute inset-0 -z-10 opacity-90"
          style={{
            background:
              "radial-gradient(60% 80% at 78% 10%, rgba(16,185,129,0.18), transparent 60%), radial-gradient(50% 60% at 10% 90%, rgba(56,189,248,0.08), transparent 60%), linear-gradient(180deg, #0B0F0E 0%, #0d1412 100%)",
          }}
        />
        <div
          className="absolute inset-0 -z-10 opacity-[0.06]"
          style={{
            backgroundImage:
              "linear-gradient(to right, #ffffff 1px, transparent 1px), linear-gradient(to bottom, #ffffff 1px, transparent 1px)",
            backgroundSize: "56px 56px",
            maskImage: "radial-gradient(ellipse at center, black 30%, transparent 75%)",
          }}
        />
        <div className="container-page grid gap-12 py-16 sm:py-20 lg:grid-cols-[1.1fr_0.9fr] lg:items-center lg:py-24">
          <div className="animate-rise">
            <span className="inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-xs font-semibold text-primary">
              <span className="live-dot" aria-hidden="true" /> Server-verified live automotive auctions
            </span>
            <h1 className="mt-6 text-4xl leading-[1.05] font-extrabold text-ink sm:text-5xl lg:text-6xl">
              Premium cars.
              <br />
              <span className="text-primary">Real-time</span> auctions.
            </h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-muted sm:text-lg">
              Bid on inspected, documented vehicles in live auctions with transparent increments, anti-sniping protection
              and instant updates. Every bid is validated atomically on the server â€” never in your browser.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link
                to="/auctions/live"
                className="inline-flex h-12 items-center gap-2 rounded-xl bg-primary px-6 text-sm font-bold text-[#04130d] transition hover:bg-primary-hover sm:text-base"
              >
                <Radio className="h-4 w-4" aria-hidden="true" /> Browse live auctions
              </Link>
              <Link
                to="/how-it-works"
                className="inline-flex h-12 items-center gap-2 rounded-xl border border-border bg-surface px-6 text-sm font-semibold text-ink transition hover:border-primary/50 sm:text-base"
              >
                How bidding works <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
            <dl className="mt-10 flex flex-wrap gap-x-10 gap-y-4 border-t border-border/70 pt-6">
              <div>
                <dt className="text-[11px] font-semibold tracking-wider text-muted uppercase">Live right now</dt>
                <dd className="mt-1 text-2xl font-bold text-ink tabular-nums">{liveCount ?? "â€”"}</dd>
              </div>
              <div>
                <dt className="text-[11px] font-semibold tracking-wider text-muted uppercase">Starting soon</dt>
                <dd className="mt-1 text-2xl font-bold text-ink tabular-nums">{upcomingCount ?? "â€”"}</dd>
              </div>
              <div>
                <dt className="text-[11px] font-semibold tracking-wider text-muted uppercase">Bid validation</dt>
                <dd className="mt-1 text-2xl font-bold text-ink">100% server</dd>
              </div>
            </dl>
          </div>

          <div className="relative hidden lg:block">
            <div className="relative overflow-hidden rounded-3xl border border-border bg-surface p-6 shadow-2xl">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-2 rounded-full border border-primary/40 bg-primary/10 px-3 py-1 text-[11px] font-bold tracking-wide text-primary uppercase">
                  <span className="live-dot" aria-hidden="true" /> Live now
                </span>
                <span className="text-xs text-muted">Auction room</span>
              </div>
              <div className="mt-5 rounded-2xl border border-border bg-black/35 p-5">
                <p className="text-[11px] font-semibold tracking-wider text-muted uppercase">Current highest bid</p>
                <p className="mt-1 text-4xl font-extrabold text-ink tabular-nums">Rs 5,050,000</p>
                <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
                  <div className="rounded-xl border border-primary/30 bg-primary/[0.07] p-3">
                    <p className="text-[11px] tracking-wider text-primary/80 uppercase">Minimum next bid</p>
                    <p className="mt-1 font-bold text-primary tabular-nums">Rs 5,100,000</p>
                  </div>
                  <div className="rounded-xl border border-border p-3">
                    <p className="text-[11px] tracking-wider text-muted uppercase">Increment</p>
                    <p className="mt-1 font-bold text-ink tabular-nums">Rs 50,000</p>
                  </div>
                </div>
                <div className="mt-4 space-y-2">
                  {[
                    ["Bidder***4821", "Rs 5,050,000"],
                    ["Bidder***1937", "Rs 5,000,000"],
                    ["Bidder***6402", "Rs 4,950,000"],
                  ].map(([name, amount], index) => (
                    <div key={name} className="flex items-center justify-between rounded-lg bg-white/[0.03] px-3 py-2 text-sm">
                      <span className="flex items-center gap-2 text-muted">
                        <span className={`h-1.5 w-1.5 rounded-full ${index === 0 ? "bg-primary" : "bg-white/20"}`} />
                        {name}
                      </span>
                      <span className="font-semibold text-ink tabular-nums">{amount}</span>
                    </div>
                  ))}
                </div>
              </div>
              <p className="mt-4 flex items-center gap-2 text-xs text-muted">
                <ShieldCheck className="h-4 w-4 text-primary" aria-hidden="true" /> Illustrative preview â€” live data is loaded from the auction room.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Featured live auctions */}
      <section className="container-page py-14 sm:py-16">
        <SectionHeader
          eyebrow="Featured lots"
          title="Live auctions closing soon"
          description="Join an auction while it is live. Bids placed in the final seconds may extend the clock."
          to="/auctions/live"
          linkLabel="All live auctions"
        />
        <AuctionSection query={featuredQuery as AuctionSectionQuery} emptyTitle="No featured auctions right now" emptyDescription="New featured lots are published regularly. Browse all live auctions to see everything currently open." />
      </section>

      {/* Upcoming */}
      <section className="border-y border-border bg-surface/30 py-14 sm:py-16">
        <div className="container-page">
          <SectionHeader
            eyebrow="Coming up"
            title="Upcoming auctions"
            description="Add upcoming lots to your watchlist â€” we will remind you before bidding opens."
            to="/auctions/upcoming"
            linkLabel="All upcoming auctions"
          />
          <AuctionSection query={upcomingQuery as AuctionSectionQuery} emptyTitle="No upcoming auctions scheduled" emptyDescription="Check back soon â€” new auction schedules are published daily." />
        </div>
      </section>

      {/* Recently completed */}
      <section className="container-page py-14 sm:py-16">
        <SectionHeader
          eyebrow="Results"
          title="Recently completed auctions"
          description="Final results are recorded once, from durable bid records. Winner identities remain private."
          to="/auctions/past"
          linkLabel="All past auctions"
        />
        <AuctionSection query={pastQuery as AuctionSectionQuery} emptyTitle="No completed auctions yet" emptyDescription="Completed and cancelled auctions will appear here with their final result status." />
      </section>

      {/* How bidding works */}
      <section className="border-y border-border bg-black/25 py-14 sm:py-16" id="how-it-works">
        <div className="container-page">
          <div className="mb-8 max-w-2xl">
            <p className="text-[11px] font-semibold tracking-[0.18em] text-primary uppercase">How bidding works</p>
            <h2 className="mt-1 text-2xl font-bold text-ink sm:text-3xl">From account to winning bid in four steps</h2>
          </div>
          <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { icon: UserPlus, title: "Create & verify your account", text: "Register with your email and verify it. Verified accounts can bid immediately â€” no manual approval." },
              { icon: Search, title: "Find a vehicle you want", text: "Review photos, specifications, condition notes and auction terms before the clock runs down." },
              { icon: Gavel, title: "Place a valid bid", text: "Bid at or above the minimum next bid. The server validates every bid against the latest committed state." },
              { icon: Trophy, title: "Follow updates & results", text: "See live bids instantly. When the auction closes, the highest qualifying bid wins and results are recorded once." },
            ].map((step, index) => {
              const Icon = step.icon;
              return (
                <li key={step.title} className="card-surface p-5">
                  <div className="flex items-center justify-between">
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/12 text-primary">
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <span className="text-3xl font-extrabold text-white/10">0{index + 1}</span>
                  </div>
                  <h3 className="mt-4 text-base font-semibold text-ink">{step.title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-muted">{step.text}</p>
                </li>
              );
            })}
          </ol>
          <p className="mt-6 text-sm text-muted">
            A winning bid may be subject to separate sale confirmation and settlement rules. This platform does not
            collect payments or deposits.
          </p>
        </div>
      </section>

      {/* Trust & safety */}
      <section className="container-page py-14 sm:py-16">
        <div className="grid gap-5 md:grid-cols-3">
          {[
            { icon: ShieldCheck, title: "Server-authoritative bidding", text: "Every bid runs inside a PostgreSQL transaction with a row lock on the auction. Client prices and countdowns are never trusted." },
            { icon: BadgeCheck, title: "Verified bidders only", text: "Accounts must verify their email before bidding. Suspended or inactive accounts are blocked on every bid and connection." },
            { icon: Timer, title: "Fair endings, anti-sniping", text: "Bids in the final seconds extend the auction so nobody loses to a last-millisecond refresh. Every extension is logged." },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <div key={item.title} className="card-surface p-6">
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/12 text-primary">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <h3 className="mt-4 text-lg font-semibold text-ink">{item.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted">{item.text}</p>
              </div>
            );
          })}
        </div>

        <div className="mt-12 flex flex-col items-start justify-between gap-5 rounded-2xl border border-primary/25 bg-[linear-gradient(120deg,rgba(16,185,129,0.14),rgba(16,185,129,0.03)_55%,transparent)] p-6 sm:p-8 md:flex-row md:items-center">
          <div>
            <h2 className="text-xl font-bold text-ink sm:text-2xl">Ready to place your first bid?</h2>
            <p className="mt-1.5 text-sm text-muted">Create a free account, verify your email and join a live auction in minutes.</p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link to="/register" className="inline-flex h-11 items-center rounded-xl bg-primary px-5 text-sm font-bold text-[#04130d] transition hover:bg-primary-hover">
              Create account
            </Link>
            <Link to="/auctions/live" className="inline-flex h-11 items-center rounded-xl border border-border bg-surface px-5 text-sm font-semibold text-ink transition hover:border-primary/50">
              See live auctions
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}

