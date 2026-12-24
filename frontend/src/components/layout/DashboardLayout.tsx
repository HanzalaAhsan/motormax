import { Bell, Gavel, Heart, History, LayoutDashboard, ShieldCheck, Trophy, UserRound } from "lucide-react";
import { NavLink, Outlet } from "react-router-dom";

import { Logo } from "@/components/layout/Logo";
import { SignOutButton } from "@/components/layout/SignOutButton";
import { BIDDER_UI } from "@/config/ui";
import { useAuth } from "@/features/auth/AuthProvider";
import { NotificationBell } from "@/features/notifications/NotificationBell";
import { cn } from "@/lib/utils";

const NAV_ITEMS = [
  { to: "/dashboard", label: "Overview", icon: LayoutDashboard, end: true, visible: BIDDER_UI.dashboardOverview },
  { to: "/dashboard/auctions", label: "My Auctions", icon: Gavel, visible: BIDDER_UI.myAuctionsPage },
  { to: "/dashboard/bids", label: "Bid History", icon: History, visible: BIDDER_UI.bidHistory },
  { to: "/dashboard/won", label: "Won Auctions", icon: Trophy, visible: BIDDER_UI.wonAuctions },
  { to: "/dashboard/watchlist", label: "Watchlist", icon: Heart, visible: BIDDER_UI.watchlist },
  { to: "/dashboard/notifications", label: "Notifications", icon: Bell, visible: BIDDER_UI.notificationsPage },
].filter((item) => item.visible);

export function DashboardLayout() {
  const { user, isAdmin } = useAuth();

  return (
    <div className="min-h-screen bg-bg">
      <header className="sticky top-0 z-30 border-b border-border bg-bg/90 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-[90rem] items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex items-center gap-4">
            <Logo />
            <span className="hidden rounded-full border border-border px-2.5 py-0.5 text-[11px] font-semibold tracking-wide text-muted uppercase sm:inline-block">
              Bidder dashboard
            </span>
          </div>
          <div className="flex items-center gap-2">
            {BIDDER_UI.notificationBell ? <NotificationBell /> : null}
            <div className="hidden items-center gap-2 rounded-[10px] border border-border bg-surface px-3 py-2 text-sm md:flex">
              <UserRound className="h-4 w-4 text-muted" aria-hidden="true" />
              <span className="max-w-40 truncate font-medium text-ink">{user?.full_name}</span>
            </div>
            <SignOutButton className="inline-flex h-10 items-center gap-1.5 rounded-[10px] border border-border px-3 text-sm font-medium text-muted transition hover:border-primary/50 hover:text-ink">
              <span>Sign out</span>
            </SignOutButton>
          </div>
        </div>
      </header>

      <div className="mx-auto flex max-w-[90rem] flex-col gap-6 px-4 py-6 sm:px-6 lg:flex-row lg:py-8">
        <aside className="lg:w-60 lg:shrink-0">
          <nav
            aria-label="Dashboard navigation"
            className="scrollbar-thin flex gap-1.5 overflow-x-auto rounded-2xl border border-border bg-surface p-2 lg:sticky lg:top-24 lg:flex-col lg:overflow-visible"
          >
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) =>
                    cn(
                      "inline-flex shrink-0 items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium whitespace-nowrap transition",
                      isActive
                        ? "bg-primary/12 text-primary ring-1 ring-primary/30"
                        : "text-muted hover:bg-white/5 hover:text-ink",
                    )
                  }
                >
                  <Icon className="h-4 w-4" aria-hidden="true" /> {item.label}
                </NavLink>
              );
            })}
            {isAdmin ? (
              <NavLink
                to="/admin"
                className="mt-1 inline-flex shrink-0 items-center gap-2.5 rounded-xl border border-border px-3 py-2.5 text-sm font-medium whitespace-nowrap text-muted transition hover:border-primary/50 hover:text-ink lg:mt-2"
              >
                <ShieldCheck className="h-4 w-4" aria-hidden="true" /> Admin console
              </NavLink>
            ) : null}
          </nav>
        </aside>
        <main className="min-w-0 flex-1">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
