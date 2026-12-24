import { Link, Navigate, Outlet, useLocation } from "react-router-dom";
import { ShieldAlert } from "lucide-react";

import { PageLoading } from "@/components/ui/States";
import { useAuth } from "@/features/auth/AuthProvider";

export function RequireAuth() {
  const { user, isLoading } = useAuth();
  const location = useLocation();
  if (isLoading) return <PageLoading label="Checking your session…" />;
  if (!user) {
    const next = `${location.pathname}${location.search}`;
    return <Navigate to={`/login?next=${encodeURIComponent(next)}`} replace />;
  }
  return <Outlet />;
}

export function ForbiddenPage() {
  return (
    <div className="container-page flex min-h-[60vh] flex-col items-center justify-center py-16 text-center">
      <span className="flex h-14 w-14 items-center justify-center rounded-full bg-danger/12 text-danger">
        <ShieldAlert className="h-7 w-7" aria-hidden="true" />
      </span>
      <p className="mt-5 text-[11px] font-semibold tracking-[0.18em] text-danger uppercase">403 · Permission denied</p>
      <h1 className="mt-1 text-2xl font-bold text-ink">Administrator access required</h1>
      <p className="mt-2 max-w-md text-sm text-muted">
        Your account does not have permission to open the admin console. If you believe this is a mistake, contact a
        platform administrator.
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <Link to="/dashboard" className="inline-flex h-11 items-center rounded-xl bg-primary px-5 text-sm font-semibold text-[#04130d] hover:bg-primary-hover">
          Back to dashboard
        </Link>
        <Link to="/" className="inline-flex h-11 items-center rounded-xl border border-border px-5 text-sm font-semibold text-ink hover:border-primary/50">
          Go to home
        </Link>
      </div>
    </div>
  );
}

export function RequireAdmin() {
  const { user, isLoading, isAdmin } = useAuth();
  const location = useLocation();
  if (isLoading) return <PageLoading label="Checking administrator access…" />;
  if (!user) {
    const next = `${location.pathname}${location.search}`;
    return <Navigate to={`/login?next=${encodeURIComponent(next)}`} replace />;
  }
  if (!isAdmin) return <ForbiddenPage />;
  return <Outlet />;
}
