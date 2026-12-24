import type { SocketStatus } from "@/hooks/useAuctionSocket";
import { cn } from "@/lib/utils";

const config: Record<SocketStatus, { label: string; dot: string; text: string }> = {
  connected: { label: "Live updates connected", dot: "bg-primary", text: "text-primary" },
  connecting: { label: "Connecting to live updates…", dot: "bg-warning animate-pulse", text: "text-warning" },
  reconnecting: { label: "Reconnecting…", dot: "bg-warning animate-pulse", text: "text-warning" },
  offline: { label: "Offline", dot: "bg-danger", text: "text-danger" },
};

export function ConnectionIndicator({
  status,
  reconnectAttempt = 0,
  className,
}: {
  status: SocketStatus;
  reconnectAttempt?: number;
  className?: string;
}) {
  const item = config[status];
  const label =
    status === "reconnecting" && reconnectAttempt > 1 ? `Reconnecting… (attempt ${reconnectAttempt})` : item.label;
  return (
    <span role="status" className={cn("inline-flex items-center gap-2 text-xs font-medium", item.text, className)}>
      <span className={cn("h-2 w-2 rounded-full", item.dot)} aria-hidden="true" />
      {label}
    </span>
  );
}
