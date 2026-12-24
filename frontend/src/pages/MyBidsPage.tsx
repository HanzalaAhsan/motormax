import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { History } from "lucide-react";
import { Link } from "react-router-dom";

import { Badge, type BadgeTone } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Field, Input, Select } from "@/components/ui/Field";
import { Pagination } from "@/components/ui/Pagination";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { bidderApi } from "@/features/bidder-dashboard/api";
import { errorMessage } from "@/lib/api";
import { BID_STATUS_LABELS, formatDateTime, formatMoney } from "@/lib/formatters";
import type { BidDerivedStatus, MyBid } from "@/types/api";

const TONE: Partial<Record<BidDerivedStatus, BadgeTone>> = {
  LEADING: "success",
  OUTBID: "warning",
  WON: "success",
  LOST: "danger",
  NOT_SOLD: "warning",
  CANCELLED: "danger",
};

export function MyBidsPage() {
  const [status, setStatus] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [page, setPage] = useState(1);
  const query = useQuery({
    queryKey: ["me", "bids", status, dateFrom, dateTo, page],
    queryFn: () =>
      bidderApi.myBids({
        status: status || undefined,
        date_from: dateFrom || undefined,
        date_to: dateTo || undefined,
        page,
        page_size: 10,
      }),
  });
  const data = query.data;
  const hasFilters = Boolean(status || dateFrom || dateTo);

  const columns: Column<MyBid>[] = [
    {
      key: "auction",
      header: "Auction & vehicle",
      render: (bid) => (
        <div className="flex items-center gap-3">
          <div className="h-12 w-16 shrink-0 overflow-hidden rounded-lg bg-black/40">
            {bid.auction.vehicle.primary_image ? (
              <img src={bid.auction.vehicle.primary_image} alt={bid.auction.vehicle.title} className="h-full w-full object-cover" loading="lazy" />
            ) : null}
          </div>
          <div className="min-w-0">
            <Link to={`/auctions/${bid.auction_id}`} className="block max-w-56 truncate font-semibold text-ink hover:text-primary">
              {bid.auction.title}
            </Link>
            <p className="text-xs text-muted">{bid.auction.vehicle.title}</p>
          </div>
        </div>
      ),
    },
    {
      key: "amount",
      header: "Bid amount",
      render: (bid) => <span className="font-semibold tabular-nums">{formatMoney(bid.amount, bid.auction.currency)}</span>,
    },
    {
      key: "created",
      header: "Placed at",
      render: (bid) => <span className="text-muted">{formatDateTime(bid.created_at)}</span>,
    },
    {
      key: "status",
      header: "Bid status",
      render: (bid) => <Badge tone={TONE[bid.bid_status] ?? "neutral"}>{BID_STATUS_LABELS[bid.bid_status] ?? bid.bid_status}</Badge>,
    },
    {
      key: "result",
      header: "Auction result",
      render: (bid) => (
        <span className="text-muted">
          {bid.auction_result ? BID_STATUS_LABELS[bid.auction_result as BidDerivedStatus] ?? bid.auction_result : bid.auction.status === "LIVE" ? "In progress" : "—"}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <p className="text-[11px] font-semibold tracking-[0.18em] text-primary uppercase">Bid ledger</p>
        <h1 className="mt-1 text-2xl font-bold text-ink sm:text-3xl">Bid history</h1>
        <p className="mt-1 text-sm text-muted">Every accepted bid is immutable and recorded with an exact timestamp.</p>
      </div>

      <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-border bg-surface p-4">
        <Field label="Status" htmlFor="bids-status" className="w-full sm:w-44">
          <Select
            id="bids-status"
            value={status}
            onChange={(event) => {
              setStatus(event.target.value);
              setPage(1);
            }}
          >
            <option value="">All statuses</option>
            <option value="LEADING">Leading</option>
            <option value="OUTBID">Outbid</option>
            <option value="WON">Won</option>
            <option value="LOST">Lost</option>
          </Select>
        </Field>
        <Field label="From date" htmlFor="bids-from" className="w-full sm:w-44">
          <Input
            id="bids-from"
            type="date"
            value={dateFrom}
            onChange={(event) => {
              setDateFrom(event.target.value);
              setPage(1);
            }}
          />
        </Field>
        <Field label="To date" htmlFor="bids-to" className="w-full sm:w-44">
          <Input
            id="bids-to"
            type="date"
            value={dateTo}
            onChange={(event) => {
              setDateTo(event.target.value);
              setPage(1);
            }}
          />
        </Field>
        {hasFilters ? (
          <Button
            variant="ghost"
            onClick={() => {
              setStatus("");
              setDateFrom("");
              setDateTo("");
              setPage(1);
            }}
          >
            Clear filters
          </Button>
        ) : null}
      </div>

      {query.isError ? (
        <ErrorState title="Couldn't load your bid history" message={errorMessage(query.error)} onRetry={() => query.refetch()} />
      ) : (
        <>
          <DataTable
            columns={columns}
            rows={data?.results ?? []}
            rowKey={(bid) => bid.id}
            loading={query.isLoading}
            caption="Your bid history"
            empty={
              <EmptyState
                icon={<History className="h-5 w-5" />}
                title={hasFilters ? "No bids match these filters" : "No bids yet"}
                description={hasFilters ? "Try widening the date range or clearing the status filter." : "Place your first bid in a live auction and it will appear here."}
                action={
                  hasFilters ? (
                    <Button variant="secondary" onClick={() => { setStatus(""); setDateFrom(""); setDateTo(""); }}>
                      Clear filters
                    </Button>
                  ) : (
                    <Link to="/auctions/live" className="inline-flex h-10 items-center rounded-[10px] bg-primary px-4 text-sm font-semibold text-[#04130d]">
                      Browse live auctions
                    </Link>
                  )
                }
              />
            }
          />
          {data ? <Pagination page={data.page} totalPages={data.total_pages} onPageChange={setPage} /> : null}
        </>
      )}
    </div>
  );
}
