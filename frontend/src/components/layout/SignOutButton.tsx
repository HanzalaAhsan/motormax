import { useState, type ReactNode } from "react";
import { LogOut } from "lucide-react";
import { useNavigate } from "react-router-dom";

import { ConfirmDialog } from "@/components/ui/Dialog";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/features/auth/AuthProvider";
import { cn } from "@/lib/utils";

export function SignOutButton({
  className,
  children,
}: {
  className?: string;
  children?: ReactNode;
}) {
  const { logout } = useAuth();
  const navigate = useNavigate();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);

  const confirmSignOut = async () => {
    setLoading(true);
    try {
      await logout();
      toast("You have been signed out.", "success");
    } catch {
      toast("Couldn't sign out right now. Please try again.", "error");
    } finally {
      setLoading(false);
      setOpen(false);
      navigate("/", { replace: true });
    }
  };

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={className}>
        {children ?? (
          <>
            <LogOut className="h-4 w-4" aria-hidden="true" />
            <span>Sign out</span>
          </>
        )}
      </button>
      <ConfirmDialog
        open={open}
        title="Sign out?"
        description="You will need to sign in again to bid, follow auctions or manage your account."
        confirmLabel="Sign out"
        cancelLabel="Stay signed in"
        tone="primary"
        loading={loading}
        onConfirm={confirmSignOut}
        onCancel={() => !loading && setOpen(false)}
      />
    </>
  );
}

export function signOutButtonClasses(extra?: string) {
  return cn(
    "inline-flex h-10 items-center gap-1.5 rounded-[10px] border border-border px-3 text-sm font-medium text-muted transition hover:border-primary/50 hover:text-ink",
    extra,
  );
}
