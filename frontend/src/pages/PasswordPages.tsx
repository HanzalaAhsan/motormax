import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { MailQuestion, ShieldCheck } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";

import { Alert } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Field";
import { authApi } from "@/features/auth/api";
import { forgotPasswordSchema, resetPasswordSchema, type ForgotPasswordValues, type ResetPasswordValues } from "@/features/auth/schemas";
import { errorMessage, isApiError } from "@/lib/api";

export function ForgotPasswordPage() {
  const [sent, setSent] = useState<{ message: string; devToken?: string } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ForgotPasswordValues>({ resolver: zodResolver(forgotPasswordSchema), defaultValues: { email: "" } });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      const result = await authApi.forgotPassword(values.email.trim());
      setSent({ message: result.message, devToken: result.dev_reset_token });
    } catch (error) {
      setFormError(errorMessage(error));
    }
  });

  return (
    <div className="container-page flex min-h-[70vh] items-center justify-center py-12">
      <div className="w-full max-w-md">
        <div className="card-surface p-6 sm:p-8">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/12 text-primary">
            <MailQuestion className="h-5 w-5" aria-hidden="true" />
          </span>
          <h1 className="mt-4 text-2xl font-bold text-ink">Forgot your password?</h1>
          <p className="mt-1.5 text-sm text-muted">Enter your account email and we will send a secure reset link.</p>

          {sent ? (
            <Alert tone="success" className="mt-5" title="Check your inbox">
              {sent.message}
              {sent.devToken ? (
                <>
                  {" "}
                  <Link to={`/reset-password?token=${encodeURIComponent(sent.devToken)}`} className="font-semibold text-primary underline">
                    Reset password now (dev mode)
                  </Link>
                </>
              ) : null}
            </Alert>
          ) : null}
          {formError ? (
            <Alert tone="danger" className="mt-5">
              {formError}
            </Alert>
          ) : null}

          <form onSubmit={onSubmit} noValidate className="mt-6 space-y-4">
            <Field label="Email address" htmlFor="forgot-email" error={errors.email?.message} required>
              <Input id="forgot-email" type="email" autoComplete="email" placeholder="you@example.com" {...register("email")} />
            </Field>
            <Button type="submit" size="lg" className="w-full" loading={isSubmitting}>
              Send reset link
            </Button>
          </form>
          <p className="mt-6 text-center text-sm text-muted">
            Remembered it?{" "}
            <Link to="/login" className="font-semibold text-primary hover:underline">
              Back to sign in
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}

export function ResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token");
  const [done, setDone] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ResetPasswordValues>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { password: "", confirm_password: "" },
  });

  const onSubmit = handleSubmit(async (values) => {
    if (!token) {
      setFormError("This reset link is missing its token. Please request a new one.");
      return;
    }
    setFormError(null);
    try {
      await authApi.resetPassword({ token, password: values.password, confirm_password: values.confirm_password });
      setDone(true);
    } catch (error) {
      setFormError(isApiError(error) ? error.message : errorMessage(error));
    }
  });

  return (
    <div className="container-page flex min-h-[70vh] items-center justify-center py-12">
      <div className="w-full max-w-md">
        <div className="card-surface p-6 sm:p-8">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/12 text-primary">
            <ShieldCheck className="h-5 w-5" aria-hidden="true" />
          </span>
          <h1 className="mt-4 text-2xl font-bold text-ink">Set a new password</h1>
          {done ? (
            <>
              <Alert tone="success" className="mt-5" title="Password updated">
                Your password has been changed. Sign in with your new password.
              </Alert>
              <Link to="/login" className="mt-5 inline-flex h-11 w-full items-center justify-center rounded-[10px] bg-primary text-sm font-semibold text-[#04130d] hover:bg-primary-hover">
                Go to sign in
              </Link>
            </>
          ) : (
            <>
              <p className="mt-1.5 text-sm text-muted">Choose a strong password of at least 8 characters.</p>
              {!token ? (
                <Alert tone="danger" className="mt-4" title="Missing reset token">
                  Request a new reset link from the{" "}
                  <Link to="/forgot-password" className="font-semibold text-primary underline">
                    forgot password
                  </Link>{" "}
                  page.
                </Alert>
              ) : null}
              {formError ? (
                <Alert tone="danger" className="mt-4">
                  {formError}
                </Alert>
              ) : null}
              <form onSubmit={onSubmit} noValidate className="mt-6 space-y-4">
                <Field label="New password" htmlFor="reset-password" error={errors.password?.message} required>
                  <Input id="reset-password" type="password" autoComplete="new-password" {...register("password")} />
                </Field>
                <Field label="Confirm new password" htmlFor="reset-confirm" error={errors.confirm_password?.message} required>
                  <Input id="reset-confirm" type="password" autoComplete="new-password" {...register("confirm_password")} />
                </Field>
                <Button type="submit" size="lg" className="w-full" loading={isSubmitting} disabled={!token}>
                  Update password
                </Button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
