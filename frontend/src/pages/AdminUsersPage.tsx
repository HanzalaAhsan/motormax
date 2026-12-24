import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Search, ShieldAlert, UserCheck, UserX } from "lucide-react";

import { Alert } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog, Dialog } from "@/components/ui/Dialog";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Field, Input, Select, Textarea } from "@/components/ui/Field";
import { Pagination } from "@/components/ui/Pagination";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { adminApi } from "@/features/admin/api";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { errorMessage } from "@/lib/api";
import { formatDateTime } from "@/lib/formatters";
import type { AdminUser } from "@/types/api";

export function AdminUsersPage() {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const debouncedSearch = useDebouncedValue(search, 350);
  const [suspendTarget, setSuspendTarget] = useState<AdminUser | null>(null);
  const [reactivateTarget, setReactivateTarget] = useState<AdminUser | null>(null);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ["admin", "users", page, debouncedSearch, statusFilter],
    queryFn: () =>
      adminApi.listUsers({ page, page_size: 10, q: debouncedSearch || undefined, status: statusFilter || undefined }),
  });
  const data = query.data;

  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: ["admin", "users"] });
    await queryClient.invalidateQueries({ queryKey: ["admin", "dashboard"] });
    await queryClient.invalidateQueries({ queryKey: ["admin", "audit-logs"] });
  };

  const statusMutation = useMutation({
    mutationFn: ({ user, action, text }: { user: AdminUser; action: "suspend" | "reactivate"; text?: string }) =>
      adminApi.setUserStatus(user.id, { action, reason: text }),
    onSuccess: async () => {
      setSuspendTarget(null);
      setReactivateTarget(null);
      setReason("");
      setReasonError(null);
      setActionError(null);
      await invalidate();
    },
    onError: (error) => {
      setActionError(errorMessage(error));
      setReasonError(errorMessage(error));
    },
  });

  const submitSuspend = () => {
    if (!suspendTarget) return;
    if (reason.trim().length < 3) {
      setReasonError("A reason of at least 3 characters is required to suspend an account.");
      return;
    }
    setReasonError(null);
    statusMutation.mutate({ user: suspendTarget, action: "suspend", text: reason.trim() });
  };

  const columns: Column<AdminUser>[] = [
    {
      key: "user",
      header: "User",
      render: (user) => (
        <div className="min-w-0">
          <p className="max-w-52 truncate font-semibold text-ink">{user.full_name}</p>
          <p className="max-w-56 truncate text-xs text-muted">{user.email}</p>
          {user.phone_number ? <p className="text-xs text-muted">{user.phone_number}</p> : null}
        </div>
      ),
    },
    {
      key: "verification",
      header: "Verification",
      render: (user) => (
        <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold uppercase ${user.is_email_verified ? "border-success/40 bg-success/10 text-success" : "border-warning/40 bg-warning/10 text-warning"}`}>
          {user.is_email_verified ? "Verified" : "Unverified"}
        </span>
      ),
    },
    {
      key: "role",
      header: "Role",
      render: (user) => (
        <span className="text-xs font-medium text-muted">
          {user.is_superuser ? "Superuser" : user.is_staff ? "Administrator" : "Bidder"}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (user) => (
        <div>
          <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold uppercase ${user.is_active && !user.is_suspended ? "border-success/40 bg-success/10 text-success" : "border-danger/40 bg-danger/10 text-danger"}`}>
            {user.is_active && !user.is_suspended ? "Active" : "Suspended"}
          </span>
          {user.suspension_reason ? <p className="mt-1 max-w-44 truncate text-[11px] text-muted" title={user.suspension_reason}>{user.suspension_reason}</p> : null}
        </div>
      ),
    },
    {
      key: "activity",
      header: "Activity",
      render: (user) => (
        <div className="text-xs text-muted">
          <p><span className="font-semibold text-ink">{user.bids_count}</span> bids · <span className="font-semibold text-ink">{user.won_count}</span> won</p>
          <p>Joined {formatDateTime(user.date_joined)}</p>
        </div>
      ),
    },
    {
      key: "actions",
      header: "Actions",
      render: (user) => (
        <div className="flex flex-wrap gap-1.5">
          {user.is_active && !user.is_suspended ? (
            <Button
              size="sm"
              variant="ghost"
              className="text-danger hover:bg-danger/10 hover:text-danger"
              onClick={() => {
                setReason("");
                setReasonError(null);
                setSuspendTarget(user);
              }}
              disabled={user.is_superuser}
            >
              <UserX className="h-3.5 w-3.5" aria-hidden="true" /> Suspend
            </Button>
          ) : (
            <Button size="sm" variant="secondary" onClick={() => setReactivateTarget(user)}>
              <UserCheck className="h-3.5 w-3.5" aria-hidden="true" /> Reactivate
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <p className="text-[11px] font-semibold tracking-[0.18em] text-primary uppercase">Accounts</p>
        <h1 className="mt-1 text-2xl font-bold text-ink sm:text-3xl">User management</h1>
        <p className="mt-1 text-sm text-muted">
          Search accounts, review verification status and suspend or reactivate bidders. Password hashes and tokens are
          never exposed.
        </p>
      </div>

      {actionError ? <Alert tone="danger" title="Action failed">{actionError}</Alert> : null}

      <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-border bg-surface p-4">
        <div className="relative min-w-56 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden="true" />
          <Input
            aria-label="Search users"
            type="search"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
            placeholder="Search name, email or phone…"
            className="pl-9"
          />
        </div>
        <div className="w-full sm:w-44">
          <Select
            aria-label="Filter users by status"
            value={statusFilter}
            onChange={(event) => {
              setStatusFilter(event.target.value);
              setPage(1);
            }}
          >
            <option value="">All accounts</option>
            <option value="active">Active</option>
            <option value="suspended">Suspended</option>
            <option value="unverified">Unverified</option>
            <option value="staff">Administrators</option>
          </Select>
        </div>
      </div>

      {query.isError ? (
        <ErrorState title="Couldn't load users" message={errorMessage(query.error)} onRetry={() => query.refetch()} />
      ) : (
        <>
          <DataTable
            columns={columns}
            rows={data?.results ?? []}
            rowKey={(user) => user.id}
            loading={query.isLoading}
            caption="User accounts"
            empty={
              <EmptyState
                icon={<ShieldAlert className="h-5 w-5" />}
                title="No users found"
                description="Try a different search term or status filter."
              />
            }
          />
          {data ? <p className="text-xs text-muted">{data.count} accounts</p> : null}
          {data ? <Pagination page={data.page} totalPages={data.total_pages} onPageChange={setPage} /> : null}
        </>
      )}

      <Dialog
        open={Boolean(suspendTarget)}
        onClose={() => setSuspendTarget(null)}
        title="Suspend account"
        description="Suspended users cannot sign in, bid or hold auction WebSocket connections. Existing bids remain recorded."
        size="sm"
        footer={
          <>
            <Button variant="outline" onClick={() => setSuspendTarget(null)} disabled={statusMutation.isPending}>
              Cancel
            </Button>
            <Button variant="danger" onClick={submitSuspend} loading={statusMutation.isPending}>
              Suspend account
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-sm text-muted">
            Account: <span className="font-semibold text-ink">{suspendTarget?.full_name}</span> ({suspendTarget?.email})
          </p>
          <Field label="Reason (recorded in the audit log)" htmlFor="suspend-reason" error={reasonError ?? undefined} required>
            <Textarea
              id="suspend-reason"
              rows={3}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="e.g. Repeated shill bidding reports under review"
            />
          </Field>
        </div>
      </Dialog>

      <ConfirmDialog
        open={Boolean(reactivateTarget)}
        title="Reactivate this account?"
        description={
          reactivateTarget
            ? `${reactivateTarget.full_name} (${reactivateTarget.email}) will be able to sign in and bid again, provided their email is verified. This action is recorded in the audit log.`
            : ""
        }
        confirmLabel="Reactivate account"
        tone="primary"
        loading={statusMutation.isPending}
        onConfirm={() => reactivateTarget && statusMutation.mutate({ user: reactivateTarget, action: "reactivate" })}
        onCancel={() => setReactivateTarget(null)}
      />
    </div>
  );
}
