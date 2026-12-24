import { useQuery } from "@tanstack/react-query";
import { Bell } from "lucide-react";
import { Link } from "react-router-dom";

import { useAuth } from "@/features/auth/AuthProvider";
import { notificationsApi } from "@/features/notifications/api";

export function NotificationBell() {
  const { isAuthenticated } = useAuth();
  const query = useQuery({
    queryKey: ["notifications", "unread-count"],
    queryFn: notificationsApi.unreadCount,
    enabled: isAuthenticated,
    refetchInterval: 20_000,
    staleTime: 10_000,
  });
  if (!isAuthenticated) return null;
  const count = query.data?.unread_count ?? 0;
  return (
    <Link
      to="/dashboard/notifications"
      aria-label={count > 0 ? `Notifications, ${count} unread` : "Notifications"}
      className="relative inline-flex h-10 w-10 items-center justify-center rounded-[10px] border border-border bg-surface text-muted transition hover:border-primary/50 hover:text-ink"
    >
      <Bell className="h-4.5 w-4.5" aria-hidden="true" />
      {count > 0 ? (
        <span
          data-testid="notification-badge"
          className="absolute -top-1.5 -right-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold text-[#04130d]"
        >
          {count > 99 ? "99+" : count}
        </span>
      ) : null}
    </Link>
  );
}
