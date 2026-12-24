import { useEffect, useState } from "react";
import { LayoutDashboard, Menu, ShieldCheck, X } from "lucide-react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";

import { Logo } from "@/components/layout/Logo";
import { SignOutButton } from "@/components/layout/SignOutButton";
import { BIDDER_UI } from "@/config/ui";
import { useAuth } from "@/features/auth/AuthProvider";
import { NotificationBell } from "@/features/notifications/NotificationBell";
import { cn } from "@/lib/utils";

const NAV_LINKS = [
  { to: "/auctions/live", label: "Live Auctions" },
  { to: "/auctions/upcoming", label: "Upcoming Auctions" },
  { to: "/auctions/past", label: "Past Auctions" },
  { to: "/how-it-works", label: "How It Works" },
];

function AppHeader() {
  const { isAuthenticated, isAdmin } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  return (
    <header className="sticky top-0 z-40 border-b border-border/80 bg-bg/85 backdrop-blur-xl">
      <div className="container-page flex h-16 items-center justify-between gap-4">
        <Logo />
        <nav aria-label="Primary" className="hidden items-center gap-1 lg:flex">
          {NAV_LINKS.map((link) => (
            <NavLink
              key={link.to}
              to={link.to}
              className={({ isActive }) =>
                cn(
                  "rounded-lg px-3 py-2 text-sm font-medium transition",
                  isActive ? "bg-white/5 text-ink" : "text-muted hover:bg-white/5 hover:text-ink",
                )
              }
            >
              {link.label}
            </NavLink>
          ))}
        </nav>

        <div className="flex items-center gap-2">
          {isAuthenticated ? (
            <>
              {BIDDER_UI.notificationBell ? <NotificationBell /> : null}
              {isAdmin ? (
                <Link
                  to="/admin"
                  className="hidden h-10 items-center gap-1.5 rounded-[10px] border border-border bg-surface px-3 text-sm font-medium text-muted transition hover:border-primary/50 hover:text-ink sm:inline-flex"
                >
                  <ShieldCheck className="h-4 w-4" aria-hidden="true" /> Admin
                </Link>
              ) : null}
              <Link
                to="/dashboard"
                className="hidden h-10 items-center gap-1.5 rounded-[10px] bg-primary px-3.5 text-sm font-semibold text-[#04130d] transition hover:bg-primary-hover sm:inline-flex"
              >
                <LayoutDashboard className="h-4 w-4" aria-hidden="true" /> Dashboard
              </Link>
              <SignOutButton className="hidden h-10 items-center gap-1.5 rounded-[10px] px-3 text-sm font-medium text-muted transition hover:bg-white/5 hover:text-ink lg:inline-flex" />
            </>
          ) : (
            <>
              <Link to="/login" className="hidden h-10 items-center rounded-[10px] px-3.5 text-sm font-semibold text-ink transition hover:bg-white/5 sm:inline-flex">
                Login
              </Link>
              <Link
                to="/register"
                className="hidden h-10 items-center rounded-[10px] bg-primary px-4 text-sm font-semibold text-[#04130d] transition hover:bg-primary-hover sm:inline-flex"
              >
                Register
              </Link>
            </>
          )}
          <button
            type="button"
            className="inline-flex h-10 w-10 items-center justify-center rounded-[10px] border border-border text-ink lg:hidden"
            aria-label={mobileOpen ? "Close navigation menu" : "Open navigation menu"}
            aria-expanded={mobileOpen}
            aria-controls="mobile-nav"
            onClick={() => setMobileOpen((open) => !open)}
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {mobileOpen ? (
        <div id="mobile-nav" className="border-t border-border bg-surface lg:hidden">
          <nav aria-label="Mobile" className="container-page flex flex-col gap-1 py-3">
            {NAV_LINKS.map((link) => (
              <NavLink
                key={link.to}
                to={link.to}
                className={({ isActive }) =>
                  cn("rounded-lg px-3 py-3 text-sm font-medium", isActive ? "bg-white/5 text-ink" : "text-muted")
                }
              >
                {link.label}
              </NavLink>
            ))}
            <div className="mt-2 grid grid-cols-2 gap-2 border-t border-border pt-3">
              {isAuthenticated ? (
                <>
                  <Link to="/dashboard" className="inline-flex h-10 items-center justify-center rounded-[10px] bg-primary text-sm font-semibold text-[#04130d]">
                    Dashboard
                  </Link>
                  {isAdmin ? (
                    <Link to="/admin" className="inline-flex h-10 items-center justify-center rounded-[10px] border border-border text-sm font-semibold text-ink">
                      Admin console
                    </Link>
                  ) : (
                    <SignOutButton className="inline-flex h-10 items-center justify-center gap-2 rounded-[10px] border border-border text-sm font-semibold text-ink">
                      Sign out
                    </SignOutButton>
                  )}
                  {isAdmin ? (
                    <SignOutButton className="col-span-2 inline-flex h-10 items-center justify-center gap-2 rounded-[10px] border border-border text-sm font-semibold text-ink">
                      Sign out
                    </SignOutButton>
                  ) : null}
                </>
              ) : (
                <>
                  <Link to="/login" className="inline-flex h-10 items-center justify-center rounded-[10px] border border-border text-sm font-semibold text-ink">
                    Login
                  </Link>
                  <Link to="/register" className="inline-flex h-10 items-center justify-center rounded-[10px] bg-primary text-sm font-semibold text-[#04130d]">
                    Register
                  </Link>
                </>
              )}
            </div>
          </nav>
        </div>
      ) : null}
    </header>
  );
}

function AppFooter() {
  return (
    <footer className="mt-20 border-t border-border bg-black/30">
      <div className="container-page grid gap-10 py-12 md:grid-cols-4">
        <div className="md:col-span-2">
          <Logo />
          <p className="mt-4 max-w-sm text-sm leading-relaxed text-muted">
            MotorMax Auctions is an automotive live auction platform with server-verified bidding, transparent bid
            increments and real-time updates. Every accepted bid is recorded atomically and cannot be altered.
          </p>
        </div>
        <div>
          <h2 className="text-xs font-semibold tracking-wider text-ink uppercase">Auctions</h2>
          <ul className="mt-3 space-y-2 text-sm text-muted">
            <li><Link to="/auctions/live" className="hover:text-primary">Live auctions</Link></li>
            <li><Link to="/auctions/upcoming" className="hover:text-primary">Upcoming auctions</Link></li>
            <li><Link to="/auctions/past" className="hover:text-primary">Past results</Link></li>
            <li><Link to="/how-it-works" className="hover:text-primary">How it works</Link></li>
          </ul>
        </div>
        <div>
          <h2 className="text-xs font-semibold tracking-wider text-ink uppercase">Help & legal</h2>
          <ul className="mt-3 space-y-2 text-sm text-muted">
            <li><Link to="/how-it-works" className="hover:text-primary">Bidding guide</Link></li>
            <li><Link to="/terms" className="hover:text-primary">Terms of use</Link></li>
            <li><Link to="/privacy" className="hover:text-primary">Privacy policy</Link></li>
            <li><Link to="/contact" className="hover:text-primary">Contact</Link></li>
          </ul>
        </div>
      </div>
      <div className="border-t border-border">
        <div className="container-page flex flex-col items-start justify-between gap-2 py-5 text-xs text-muted sm:flex-row sm:items-center">
          <p>© {new Date().getFullYear()} MotorMax Auctions. All rights reserved.</p>
          <p>Demo vehicle imagery is original placeholder artwork. Winning bids may be subject to separate sale confirmation.</p>
        </div>
      </div>
    </footer>
  );
}

export function PublicLayout() {
  return (
    <div className="flex min-h-screen flex-col bg-bg">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-[#04130d]"
      >
        Skip to content
      </a>
      <AppHeader />
      <main id="main-content" className="flex-1">
        <Outlet />
      </main>
      <AppFooter />
    </div>
  );
}
