import { Badge, type BadgeTone } from "@/components/ui/Card";
import { AUCTION_STATUS_LABELS } from "@/lib/formatters";
import type { AuctionStatus } from "@/types/api";

const toneByStatus: Record<AuctionStatus, BadgeTone> = {
  DRAFT: "neutral",
  UPCOMING: "upcoming",
  LIVE: "live",
  COMPLETED: "success",
  CANCELLED: "danger",
  UNSOLD: "warning",
};

export function AuctionStatusBadge({ status, className }: { status: AuctionStatus; className?: string }) {
  return (
    <Badge tone={toneByStatus[status]} className={className}>
      {status === "LIVE" ? <span className="live-dot" aria-hidden="true" /> : null}
      {AUCTION_STATUS_LABELS[status] ?? status}
    </Badge>
  );
}
