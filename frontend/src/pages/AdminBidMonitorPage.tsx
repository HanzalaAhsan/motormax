import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Activity, Gavel, RefreshCw, ShieldCheck, Timer } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";

import { Card, CardHeader } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Select } from "@/components/ui/Field";
import { Pagination } from "@/components/ui/Pagination";
import { EmptyState, ErrorState, LoadingSkeleton } from "@/components/ui/States";
import { AuctionStatusBadge } from "@/features/auctions/components/AuctionStatusBadge";
import { adminApi } from "@/features/admin/api";
import { errorMessage } from "@/lib/api";
import { formatDateTime, formatMoney } from "@/lib/formatters";
import type { AdminAuction, AdminBid } from "@/types/api";

export function AdminBidMonitorPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedId = searchParams.get("auction") ?? "";
  const [bidPage, setBidPage] = useState(1);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const auctionsQuery = useQuery({
    queryKey: ["admin", "auctions", "monitor"],
    queryFn: () => adminApi.listAuctions({ page_size: 50 }),
    refetchInterval: 10_000,
  });
  const auctions = auctionsQuery.data?.results ?? [];
  const selected = auctions.find((auction) => auction.id === selectedId) ?? null;

  const bidsQuery = useQuery({
    queryKey: ["admin", "auction-bids", selectedId, bidPage],
    queryFn: () => adminApi.auctionBids(selectedId, { page: bidPage, page_size: 10 }),
    enabled: Boolean(selectedId),
    refetchInterval: 8_000,
  });

  // Track refreshes for the "last updated" indicator.
  if (auctionsQuery.dataUpdatedAt && (!lastUpdated || lastUpdated.getTime() !== auctionsQuery.dataUpdatedAt)) {
    setLastUpdated(new Date(auctionsQuery.dataUpdatedAt));
  }

  const selectAuction = (id: string) => {
    setBidPage(1);
    setSearchParams(id ? { auction: id } : {});
  };

  const auctionColumns: Column<AdminAuction>[] = [
    {
      key: "auction",
      header: "Auction / vehicle",
      render: (auction) => (
        <div className="min-w-0">
          <Link to={`/auctions/${auction.id}`} className="block max-w-56 truncate font-semibold text-ink hover:text-primary">
            {auction.title}
          </Link>
          <p className="text-xs text-muted">{auction.vehicle.title}</p>
        </div>
      ),
    },
    { key: "status", header: "Status", render: (auction) => <AuctionStatusBadge status={auction.status} /> },
    {
      key: "price",
      header: "Current highest bid",
      render: (auction) => (
        <div>
          <p className="font-semibold tabular-nums">{formatMoney(auction.current_price, auction.currency)}</p>
          <p className="text-xs text-muted tabular-nums">Next {formatMoney(auction.minimum_next_bid, auction.currency)}</p>
        </div>
      ),
    },
    {
      key: "bids",
      header: "Accepted bids",
      render: (auction) => (
        <div>
          <p className="font-semibold tabular-nums">{auction.bids_count}</p>
          <p className="text-xs text-muted">{auction.last_bid_at ? `Last ${formatDateTime(auction.last_bid_at)}` : "No bids"}</p>
        </div>
      ),
    },
    {
      key: "extensions",
      header: "Extensions",
      render: (auction) => (
        <span className="text-xs text-muted tabular-nums">
          {auction.extension_count}
          {auction.maximum_extensions !== null ? ` / ${auction.maximum_extensions}` : ""}
        </span>
      ),
    },
    {
      key: "action",
      header: "",
      render: (auction) => (
        <Button size="sm" variant={auction.id === selectedId ? "primary" : "secondary"} onClick={() => selectAuction(auction.id)}>
          Inspect bids
        </Button>
      ),
    },
  ];

  const bidColumns: Column<AdminBid>[] = [
    { key: "time", header: "Accepted at", render: (bid) => <span className="text-muted">{formatDateTime(bid.created_at)}</span> },
    {
      key: "bidder",
      header: "Bidder",
      render: (bid) => (
        <div>
          <p className="font-medium text-ink">{bid.bidder_name ?? "—"}</p>
          <p className="text-xs text-muted">{bid.bidder_email ?? "—"}</p>
        </div>
      ),
    },
    { key: "amount", header: "Amount", render: (bid) => <span className="font-bold tabular-nums">{formatMoney(bid.amount, selected?.currency ?? "PKR")}</span> },
    {
      key: "status",
      header: "Status",
      render: (bid) => <span className="inline-flex rounded-full border border-success/40 bg-success/10 px-2.5 py-0.5 text-[11px] font-semibold text-success uppercase">{bid.status}</span>,
    },
    {
      key: "idempotency",
      header: "Idempotency key",
      render: (bid) => <code className="max-w-40 truncate text-xs text-muted">{bid.idempotency_key ?? "—"}</code>,
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold tracking-[0.18em] text-primary uppercase">Live oversight</p>
          <h1 className="mt-1 text-2xl font-bold text-ink sm:text-3xl">Auction bid monitoring</h1>
          <p className="mt-1 text-sm text-muted">
            Accepted bids are immutable. Corrections are not available through ordinary admin screens — a recorded audit
            trail is preserved for every privileged action.
          </p>
        </div>
        <Button
          variant="secondary"
          onClick={() => {
            auctionsQuery.refetch();
            if (selectedId) bidsQuery.refetch();
          }}
          loading={auctionsQuery.isFetching || bidsQuery.isFetching}
        >
          <RefreshCw className="h-4 w-4" aria-hidden="true" /> Refresh
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-2xl border border-border bg-surface px-4 py-3 text-xs text-muted">
        <span className="inline-flex items-center gap-1.5">
          <ShieldCheck className="h-4 w-4 text-primary" aria-hidden="true" /> Server-authoritative bid processing healthy
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Activity className="h-4 w-4 text-primary" aria-hidden="true" /> Auto-refresh every 10s
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Timer className="h-4 w-4 text-primary" aria-hidden="true" /> Last updated {lastUpdated ? lastUpdated.toLocaleTimeString() : "—"}
        </span>
      </div>

      {auctionsQuery.isError ? (
        <ErrorState title="Couldn't load auctions" message={errorMessage(auctionsQuery.error)} onRetry={() => auctionsQuery.refetch()} />
      ) : auctionsQuery.isLoading ? (
        <LoadingSkeleton className="h-64 w-full" />
      ) : auctions.length === 0 ? (
        <EmptyState icon={<Gavel className="h-5 w-5" />} title="No auctions to monitor" description="Create and publish an auction to start monitoring bids." />
      ) : (
        <>
          <Card>
            <CardHeader title="Auctions overview" description="Current price, accepted bid count, last bid time and status for every auction." />
            <div className="p-4">
              <DataTable
                columns={auctionColumns}
                rows={auctions}
                rowKey={(auction) => auction.id}
                caption="Auction monitoring table"
                empty={<EmptyState title="No auctions" />}
              />
            </div>
          </Card>

          <Card>
            <CardHeader
              title={selected ? `Bid audit · ${selected.title}` : "Bid audit"}
              description={selected ? "Full bidder detail is visible to administrators only. Accepted bids cannot be edited or deleted." : "Select an auction above to inspect its accepted bids."}
              action={
                auctions.length > 0 ? (
                  <Select
                    aria-label="Select auction to inspect"
                    value={selectedId}
                    onChange={(event) => selectAuction(event.target.value)}
                    className="w-full min-w-56 sm:w-auto"
                  >
                    <option value="">Select an auction…</option>
                    {auctions.map((auction) => (
                      <option key={auction.id} value={auction.id}>
                        {auction.title} · {auction.status}
                      </option>
                    ))}
                  </Select>
                ) : null
              }
            />
            <div className="space-y-4 p-4">
              {!selectedId ? (
                <EmptyState title="No auction selected" description="Choose an auction from the table or the dropdown to review its accepted bid history." />
              ) : bidsQuery.isError ? (
                <ErrorState title="Couldn't load bid audit" message={errorMessage(bidsQuery.error)} onRetry={() => bidsQuery.refetch()} />
              ) : (
                <>
                  {selected ? (
                    <div className="grid gap-3 sm:grid-cols-4">
                      <div className="rounded-xl border border-primary/30 bg-primary/[0.07] p-3">
                        <p className="text-[11px] font-semibold tracking-wider text-primary/80 uppercase">Current highest bid</p>
                        <p className="mt-1 text-lg font-bold text-ink tabular-nums">{formatMoney(selected.current_price, selected.currency)}</p>
                      </div>
                      <div className="rounded-xl border border-border p-3">
                        <p className="text-[11px] font-semibold tracking-wider text-muted uppercase">Accepted bids</p>
                        <p className="mt-1 text-lg font-bold text-ink tabular-nums">{selected.bids_count}</p>
                      </div>
                      <div className="rounded-xl border border-border p-3">
                        <p className="text-[11px] font-semibold tracking-wider text-muted uppercase">Last bid time</p>
                        <p className="mt-1 text-sm font-semibold text-ink">{selected.last_bid_at ? formatDateTime(selected.last_bid_at) : "No bids yet"}</p>
                      </div>
                      <div className="rounded-xl border border-border p-3">
                        <p className="text-[11px] font-semibold tracking-wider text-muted uppercase">Status</p>
                        <div className="mt-1.5"><AuctionStatusBadge status={selected.status} /></div>
                      </div>
                    </div>
                  ) : null}
                  <DataTable
                    columns={bidColumns}
                    rows={bidsQuery.data?.results ?? []}
                    rowKey={(bid) => bid.id}
                    loading={bidsQuery.isLoading}
                    caption="Accepted bid audit"
                    empty={<EmptyState title="No accepted bids yet" description="Bids will appear here the moment the server accepts them." />}
                  />
                  {bidsQuery.data ? <Pagination page={bidsQuery.data.page} totalPages={bidsQuery.data.total_pages} onPageChange={setBidPage} /> : null}
                </>
              )}
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
