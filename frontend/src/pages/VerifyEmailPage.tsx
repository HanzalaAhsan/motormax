import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, MailCheck, ShieldAlert } from "lucide-react";
import { Link, useLocation, useSearchParams } from "react-router-dom";

import { Alert } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Field";
import { Spinner } from "@/components/ui/States";
import { authApi } from "@/features/auth/api";
import { useAuth } from "@/features/auth/AuthProvider";
import { errorMessage, isApiError } from "@/lib/api";

interface VerifyState {
  email?: string;
  devToken?: string;
  registered?: boolean;
}

export function VerifyEmailPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token");
  const location = useLocation();
  const state = (location.state ?? {}) as VerifyState;
  const { isAuthenticated, refreshUser } = useAuth();
  const [email, setEmail] = useState(state.email ?? "");
  const [resendStatus, setResendStatus] = useState<{ type: "success" | "error"; message: string; devToken?: string } | null>(null);
  const [resending, setResending] = useState(false);

  const verifyQuery = useQuery({
    queryKey: ["verify-email", token],
    queryFn: () => authApi.verifyEmail(token as string),
    enabled: Boolean(token),
    retry: false,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });

  useEffect(() => {
    // Verifying an email does not create a login session: the user still signs in.
    // If the same browser already has a session, refresh so `is_email_verified` updates.
    if (verifyQuery.isSuccess && isAuthenticated) {
      refreshUser();
    }
  }, [verifyQuery.isSuccess, isAuthenticated, refreshUser]);

  const handleResend = async (event: React.FormEvent) => {
    event.preventDefault();
    setResendStatus(null);
    if (!email.trim()) {
      setResendStatus({ type: "error", message: "Enter your email address first." });
      return;
    }
    setResending(true);
    try {
      const result = await authApi.resendVerification(email.trim());
      setResendStatus({ type: "success", message: result.message, devToken: result.dev_verification_token });
    } catch (error) {
      setResendStatus({ type: "error", message: errorMessage(error) });
    } finally {
      setResending(false);
    }
  };

  const renderResendForm = () => (
    <form onSubmit={handleResend} className="mt-5 space-y-3" noValidate>
      <Field label="Email address" htmlFor="verify-email-address">
        <Input
          id="verify-email-address"
          type="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="you@example.com"
          autoComplete="email"
        />
      </Field>
      <Button type="submit" variant="secondary" loading={resending} className="w-full">
        Resend verification email
      </Button>
      {resendStatus ? (
        <Alert tone={resendStatus.type === "success" ? "success" : "danger"}>
          {resendStatus.message}
          {resendStatus.devToken ? (
            <>
              {" "}
              <Link to={`/verify-email?token=${encodeURIComponent(resendStatus.devToken)}`} className="font-semibold text-primary underline">
                Verify now (dev mode)
              </Link>
            </>
          ) : null}
        </Alert>
      ) : null}
    </form>
  );

  return (
    <div className="container-page flex min-h-[70vh] items-center justify-center py-12">
      <div className="w-full max-w-md">
        <div className="card-surface p-6 sm:p-8">
          {token ? (
            verifyQuery.isLoading ? (
              <div className="flex flex-col items-center py-8 text-center">
                <Spinner />
                <p className="mt-4 text-sm text-muted">Verifying your email address…</p>
              </div>
            ) : verifyQuery.isSuccess ? (
              <div className="text-center">
                <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-success/12 text-success">
                  <CheckCircle2 className="h-7 w-7" aria-hidden="true" />
                </span>
                <h1 className="mt-4 text-2xl font-bold text-ink">Email verified</h1>
                <p className="mt-2 text-sm text-muted">
                  {verifyQuery.data.user.email} is verified. You can now place bids in live auctions.
                </p>
                <div className="mt-6 flex flex-col gap-2">
                  {isAuthenticated ? (
                    <Link to="/auctions/live" className="inline-flex h-11 items-center justify-center rounded-[10px] bg-primary text-sm font-semibold text-[#04130d] hover:bg-primary-hover">
                      Browse live auctions
                    </Link>
                  ) : (
                    <>
                      <Link to="/login" className="inline-flex h-11 items-center justify-center rounded-[10px] bg-primary text-sm font-semibold text-[#04130d] hover:bg-primary-hover">
                        Sign in to start bidding
                      </Link>
                      <Link to="/auctions/live" className="inline-flex h-11 items-center justify-center rounded-[10px] border border-border text-sm font-semibold text-ink hover:border-primary/50">
                        Browse auctions
                      </Link>
                    </>
                  )}
                </div>
              </div>
            ) : (
              <div>
                <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-danger/12 text-danger">
                  <ShieldAlert className="h-7 w-7" aria-hidden="true" />
                </span>
                <h1 className="mt-4 text-center text-2xl font-bold text-ink">Verification failed</h1>
                <Alert tone="danger" className="mt-4">
                  {errorMessage(verifyQuery.error)}
                </Alert>
                {isApiError(verifyQuery.error) && verifyQuery.error.code === "INVALID_VERIFICATION_TOKEN" ? (
                  <p className="mt-3 text-center text-sm text-muted">Request a fresh verification link below.</p>
                ) : null}
                {renderResendForm()}
              </div>
            )
          ) : (
            <div>
              <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-primary/12 text-primary">
                <MailCheck className="h-7 w-7" aria-hidden="true" />
              </span>
              <h1 className="mt-4 text-center text-2xl font-bold text-ink">
                {state.registered ? "Check your inbox" : "Verify your email"}
              </h1>
              <p className="mt-2 text-center text-sm text-muted">
                {state.registered
                  ? `We sent a verification link to ${state.email ?? "your email address"}. Click the link to activate bidding.`
                  : "Enter your email address and we will send a fresh verification link."}
              </p>
              {state.devToken ? (
                <Alert tone="info" className="mt-4" title="Development mode">
                  Email delivery is simulated in development.{" "}
                  <Link to={`/verify-email?token=${encodeURIComponent(state.devToken)}`} className="font-semibold text-primary underline">
                    Verify this account now
                  </Link>
                </Alert>
              ) : null}
              {renderResendForm()}
              <p className="mt-5 text-center text-sm text-muted">
                Already verified?{" "}
                <Link to="/login" className="font-semibold text-primary hover:underline">
                  Sign in
                </Link>
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
