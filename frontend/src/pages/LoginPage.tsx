import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowRight, KeyRound } from "lucide-react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";

import { Alert } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Field";
import { useAuth } from "@/features/auth/AuthProvider";
import { loginSchema, type LoginValues } from "@/features/auth/schemas";
import { errorMessage, isApiError } from "@/lib/api";

function safeNext(next: string | null): string {
  if (!next || !next.startsWith("/") || next.startsWith("//")) return "/dashboard";
  return next;
}

export function LoginPage() {
  const { login, isAuthenticated, isLoading } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const next = safeNext(searchParams.get("next"));
  const [formError, setFormError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginValues>({ resolver: zodResolver(loginSchema), defaultValues: { email: "", password: "" } });

  if (!isLoading && isAuthenticated) return <Navigate to={next} replace />;

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await login({ email: values.email.trim(), password: values.password });
      navigate(next, { replace: true });
    } catch (error) {
      if (isApiError(error) && error.code === "ACCOUNT_SUSPENDED") {
        setFormError("This account has been suspended. Please contact support.");
      } else if (isApiError(error) && error.code === "INVALID_CREDENTIALS") {
        setFormError("Invalid email or password. Please check your details and try again.");
      } else {
        setFormError(errorMessage(error));
      }
    }
  });

  return (
    <div className="container-page flex min-h-[70vh] items-center justify-center py-12">
      <div className="w-full max-w-md">
        <div className="card-surface p-6 sm:p-8">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/12 text-primary">
            <KeyRound className="h-5 w-5" aria-hidden="true" />
          </span>
          <h1 className="mt-4 text-2xl font-bold text-ink">Welcome back</h1>
          <p className="mt-1.5 text-sm text-muted">Sign in to bid, track your auctions and manage your watchlist.</p>

          {formError ? (
            <Alert tone="danger" className="mt-5" title="Sign in failed">
              {formError}
            </Alert>
          ) : null}

          <form onSubmit={onSubmit} noValidate className="mt-6 space-y-4">
            <Field label="Email address" htmlFor="login-email" error={errors.email?.message} required>
              <Input id="login-email" type="email" autoComplete="email" placeholder="you@example.com" aria-invalid={Boolean(errors.email)} {...register("email")} />
            </Field>
            <Field label="Password" htmlFor="login-password" error={errors.password?.message} required>
              <Input id="login-password" type="password" autoComplete="current-password" placeholder="••••••••" aria-invalid={Boolean(errors.password)} {...register("password")} />
            </Field>
            <div className="flex justify-end">
              <Link to="/forgot-password" className="text-xs font-semibold text-primary hover:underline">
                Forgot password?
              </Link>
            </div>
            <Button type="submit" size="lg" className="w-full" loading={isSubmitting}>
              Sign in <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </form>

          <p className="mt-6 text-center text-sm text-muted">
            New to MotorMax?{" "}
            <Link to={`/register${searchParams.get("next") ? `?next=${encodeURIComponent(next)}` : ""}`} className="font-semibold text-primary hover:underline">
              Create an account
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
