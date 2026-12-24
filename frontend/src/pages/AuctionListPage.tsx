import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Filter, Search, SlidersHorizontal, X } from "lucide-react";
import { useSearchParams } from "react-router-dom";

import { Button } from "@/components/ui/Button";
import { Input, Select } from "@/components/ui/Field";
import { Pagination } from "@/components/ui/Pagination";
import { CardGridSkeleton, EmptyState, ErrorState } from "@/components/ui/States";
import { auctionsApi, type AuctionListParams } from "@/features/auctions/api";
import { AuctionCard } from "@/features/auctions/components/AuctionCard";
import {
  countActiveFilters,
  FilterDrawer,
  type AuctionFilters,
} from "@/features/auctions/components/FilterDrawer";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { errorMessage } from "@/lib/api";

type Kind = "live" | "upcoming" | "past";

const COPY: Record<Kind, { eyebrow: string; title: string; description: string; emptyTitle: string; emptyDescription: string }> = {
  live: {
    eyebrow: "Auction room",
    title: "Live auctions",
    description: "Bidding is open right now. Place a bid and watch the room update in real time.",
    emptyTitle: "No live auctions match your filters",
    emptyDescription: "Try clearing a filter or check the upcoming auctions — new lots go live every day.",
  },
  upcoming: {
    eyebrow: "Coming up",
    title: "Upcoming auctions",
    description: "Scheduled lots that have not opened for bidding yet. Add them to your watchlist and get a reminder.",
    emptyTitle: "No upcoming auctions found",
    emptyDescription: "There are no scheduled auctions matching these filters yet. Check back soon.",
  },
  past: {
    eyebrow: "Results",
    title: "Past auctions",
    description: "Completed, unsold and cancelled auctions with final recorded results. Winner identities stay private.",
    emptyTitle: "No past auctions found",
    emptyDescription: "Completed and cancelled auctions will appear here once they are finalized.",
  },
};

const SORT_OPTIONS: Record<Kind, { value: string; label: string }[]> = {
  live: [
    { value: "ending_soon", label: "Ending soon" },
    { value: "highest_bid", label: "Highest bid" },
    { value: "newest", label: "Newest" },
  ],
  upcoming: [
    { value: "starting_soon", label: "Starting soon" },
    { value: "newest", label: "Newest" },
  ],
  past: [
    { value: "recently_ended", label: "Recently ended" },
    { value: "highest_bid", label: "Highest bid" },
    { value: "newest", label: "Newest" },
  ],
};

const FILTER_KEYS: (keyof AuctionFilters)[] = [
  "make",
  "model",
  "body_type",
  "transmission",
  "fuel_type",
  "year_min",
  "year_max",
  "location",
];

function readFilters(params: URLSearchParams): AuctionFilters {
  return {
    q: params.get("q") ?? "",
    make: params.get("make") ?? "",
    model: params.get("model") ?? "",
    body_type: params.get("body_type") ?? "",
    transmission: params.get("transmission") ?? "",
    fuel_type: params.get("fuel_type") ?? "",
    year_min: params.get("year_min") ?? "",
    year_max: params.get("year_max") ?? "",
    location: params.get("location") ?? "",
  };
}

export function AuctionListPage({ kind }: { kind: Kind }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const copy = COPY[kind];
  const filters = useMemo(() => readFilters(searchParams), [searchParams]);
  const page = Number(searchParams.get("page") ?? "1") || 1;
  const ordering = searchParams.get("ordering") ?? SORT_OPTIONS[kind][0].value;
  const pastStatus = searchParams.get("status") ?? "";
  const [searchInput, setSearchInput] = useState(filters.q);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const debouncedSearch = useDebouncedValue(searchInput, 350);

  useEffect(() => {
    setSearchInput(filters.q);
  }, [filters.q]);

  useEffect(() => {
    if (debouncedSearch.trim() === filters.q) return;
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (debouncedSearch.trim()) next.set("q", debouncedSearch.trim());
        else next.delete("q");
        next.delete("page");
        return next;
      },
      { replace: true },
    );
  }, [debouncedSearch, filters.q, setSearchParams]);

  const params: AuctionListParams = {
    page,
    page_size: 9,
    q: filters.q || undefined,
    make: filters.make || undefined,
    model: filters.model || undefined,
    body_type: filters.body_type || undefined,
    transmission: filters.transmission || undefined,
    fuel_type: filters.fuel_type || undefined,
    year_min: filters.year_min || undefined,
    year_max: filters.year_max || undefined,
    location: filters.location || undefined,
    ordering,
    ...(kind === "past" && pastStatus ? { status: pastStatus } : {}),
  };

  const query = useQuery({
    queryKey: ["auction-lists", kind, searchParams.toString()],
    queryFn: () => {
      if (kind === "live") return auctionsApi.listLive(params);
      if (kind === "upcoming") return auctionsApi.listUpcoming(params);
      return auctionsApi.listPast(params);
    },
    placeholderData: (previous) => previous,
  });

  const optionsQuery = useQuery({
    queryKey: ["auction-filter-options"],
    queryFn: auctionsApi.filterOptions,
    staleTime: 5 * 60_000,
  });

  const setParam = (key: string, value: string) => {
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      if (value) next.set(key, value);
      else next.delete(key);
      if (key !== "page") next.delete("page");
      return next;
    });
  };

  const applyFilters = (next: AuctionFilters) => {
    setSearchParams((current) => {
      const paramsNext = new URLSearchParams(current);
      FILTER_KEYS.forEach((key) => {
        if (next[key]) paramsNext.set(key, next[key]);
        else paramsNext.delete(key);
      });
      paramsNext.delete("page");
      return paramsNext;
    });
  };

  const clearAll = () => {
    setSearchInput("");
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      ["q", ...FILTER_KEYS, "page", "status"].forEach((key) => next.delete(key));
      return next;
    });
  };

  const activeFilterCount = countActiveFilters(filters) + (kind === "past" && pastStatus ? 1 : 0);
  const hasAnyFilter = activeFilterCount > 0 || Boolean(filters.q);
  const data = query.data;

  const activeChips = FILTER_KEYS.filter((key) => filters[key]).map((key) => ({
    key,
    label: `${key.replace("_", " ")}: ${filters[key]}`,
  }));

  return (
    <div className="container-page py-10 sm:py-12">
      <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-2xl">
          <p className="text-[11px] font-semibold tracking-[0.18em] text-primary uppercase">{copy.eyebrow}</p>
          <h1 className="mt-1 text-3xl font-extrabold text-ink sm:text-4xl">{copy.title}</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted sm:text-base">{copy.description}</p>
        </div>
        {data ? (
          <p className="text-sm text-muted" data-testid="result-count" aria-live="polite">
            <span className="font-semibold text-ink">{data.count}</span> {data.count === 1 ? "auction" : "auctions"} found
          </p>
        ) : null}
      </div>

      <div className="mt-7 flex flex-col gap-3 rounded-2xl border border-border bg-surface p-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden="true" />
          <Input
            type="search"
            aria-label="Search auctions by make, model or keyword"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder="Search make, model, variant or city…"
            className="h-11 pl-9"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          {kind === "past" ? (
            <Select
              aria-label="Filter by result status"
              value={pastStatus}
              onChange={(event) => setParam("status", event.target.value)}
              className="h-11 w-auto min-w-36"
            >
              <option value="">All results</option>
              <option value="COMPLETED">Sold</option>
              <option value="UNSOLD">Unsold</option>
              <option value="CANCELLED">Cancelled</option>
            </Select>
          ) : null}
          <Button variant="secondary" className="h-11" onClick={() => setDrawerOpen(true)} aria-label={`Open filters, ${activeFilterCount} active`}>
            <Filter className="h-4 w-4" aria-hidden="true" /> Filters
            {activeFilterCount > 0 ? (
              <span className="ml-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-[11px] font-bold text-[#04130d]">
                {activeFilterCount}
              </span>
            ) : null}
          </Button>
          <div className="relative">
            <SlidersHorizontal className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden="true" />
            <Select
              aria-label="Sort auctions"
              value={ordering}
              onChange={(event) => setParam("ordering", event.target.value)}
              className="h-11 w-auto min-w-40 pl-9"
            >
              {SORT_OPTIONS[kind].map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </div>
        </div>
      </div>

      {activeChips.length > 0 ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {activeChips.map((chip) => (
            <button
              key={chip.key}
              type="button"
              onClick={() => applyFilters({ ...filters, [chip.key]: "" })}
              className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1 text-xs font-medium text-ink capitalize transition hover:border-danger/50 hover:text-danger"
            >
              {chip.label} <X className="h-3 w-3" aria-hidden="true" />
            </button>
          ))}
          <button type="button" onClick={clearAll} className="text-xs font-semibold text-primary hover:underline">
            Clear all
          </button>
        </div>
      ) : null}

      <div className="mt-7">
        {query.isLoading ? (
          <CardGridSkeleton count={6} />
        ) : query.isError ? (
          <ErrorState title="Couldn't load auctions" message={errorMessage(query.error)} onRetry={() => query.refetch()} />
        ) : data && data.results.length === 0 ? (
          <EmptyState
            title={copy.emptyTitle}
            description={copy.emptyDescription}
            action={
              hasAnyFilter ? (
                <Button variant="secondary" onClick={clearAll}>
                  Clear filters
                </Button>
              ) : undefined
            }
          />
        ) : data ? (
          <>
            <div className={`grid gap-5 sm:grid-cols-2 lg:grid-cols-3 ${query.isFetching ? "opacity-70 transition-opacity" : ""}`}>
              {data.results.map((auction) => (
                <AuctionCard key={auction.id} auction={auction} variant={kind === "past" ? "past" : "default"} />
              ))}
            </div>
            <Pagination
              page={data.page}
              totalPages={data.total_pages}
              onPageChange={(nextPage) => {
                setParam("page", String(nextPage));
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
              className="mt-10"
            />
          </>
        ) : null}
      </div>

      <FilterDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        options={optionsQuery.data}
        value={filters}
        onApply={applyFilters}
      />
    </div>
  );
}

export function LiveAuctionsPage() {
  return <AuctionListPage kind="live" />;
}

export function UpcomingAuctionsPage() {
  return <AuctionListPage kind="upcoming" />;
}

export function PastAuctionsPage() {
  return <AuctionListPage kind="past" />;
}
