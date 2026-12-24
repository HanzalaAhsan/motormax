import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { UserPlus } from "lucide-react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";

import { Alert } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Field";
import { useAuth } from "@/features/auth/AuthProvider";
import { registerSchema, type RegisterValues } from "@/features/auth/schemas";
import { errorMessage, isApiError } from "@/lib/api";

function firstFieldError(details: Record<string, unknown>): string | null {
  for (const value of Object.values(details)) {
    if (Array.isArray(value) && typeof value[0] === "string") return value[0];
    if (typeof value === "string") return value;
  }
  return null;
}

export function RegisterPage() {
  const { register: registerUser, isAuthenticated, isLoading } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const nextParam = searchParams.get("next");
  const next = nextParam && nextParam.startsWith("/") && !nextParam.startsWith("//") ? nextParam : "/dashboard";
  const [formError, setFormError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RegisterValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      full_name: "",
      email: "",
      phone_number: "",
      password: "",
      confirm_password: "",
      accept_terms: false,
    },
  });

  if (!isLoading && isAuthenticated) return <Navigate to={next} replace />;

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      const result = await registerUser({
        full_name: values.full_name.trim(),
        email: values.email.trim(),
        phone_number: values.phone_number?.trim() ?? "",
        password: values.password,
        confirm_password: values.confirm_password,
        accept_terms: values.accept_terms,
      });
      navigate("/verify-email", {
        state: { email: result.user.email, devToken: result.dev_verification_token, registered: true },
      });
    } catch (error) {
      if (isApiError(error)) {
        const fieldError = firstFieldError(error.details);
        setFormError(fieldError ?? error.message);
      } else {
        setFormError(errorMessage(error));
      }
    }
  });

  return (
    <div className="container-page flex min-h-[70vh] items-center justify-center py-12">
      <div className="w-full max-w-lg">
        <div className="card-surface p-6 sm:p-8">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/12 text-primary">
            <UserPlus className="h-5 w-5" aria-hidden="true" />
          </span>
          <h1 className="mt-4 text-2xl font-bold text-ink">Create your bidder account</h1>
          <p className="mt-1.5 text-sm text-muted">
            Registration is automatic — verify your email and you can bid immediately. No manual approval needed.
          </p>

          {formError ? (
            <Alert tone="danger" className="mt-5" title="Registration failed">
              {formError}
            </Alert>
          ) : null}

          <form onSubmit={onSubmit} noValidate className="mt-6 space-y-4">
            <Field label="Full name" htmlFor="register-name" error={errors.full_name?.message} required>
              <Input id="register-name" autoComplete="name" placeholder="e.g. Ayesha Khan" aria-invalid={Boolean(errors.full_name)} {...register("full_name")} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Email address" htmlFor="register-email" error={errors.email?.message} required>
                <Input id="register-email" type="email" autoComplete="email" placeholder="you@example.com" aria-invalid={Boolean(errors.email)} {...register("email")} />
              </Field>
              <Field label="Phone number" htmlFor="register-phone" error={errors.phone_number?.message} hint="Optional. Used for auction updates.">
                <Input id="register-phone" type="tel" autoComplete="tel" placeholder="+92 300 1234567" {...register("phone_number")} />
              </Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Password" htmlFor="register-password" error={errors.password?.message} hint="At least 8 characters." required>
                <Input id="register-password" type="password" autoComplete="new-password" aria-invalid={Boolean(errors.password)} {...register("password")} />
              </Field>
              <Field label="Confirm password" htmlFor="register-confirm" error={errors.confirm_password?.message} required>
                <Input id="register-confirm" type="password" autoComplete="new-password" aria-invalid={Boolean(errors.confirm_password)} {...register("confirm_password")} />
              </Field>
            </div>
            <div>
              <label className="flex cursor-pointer items-start gap-2.5 text-sm text-muted">
                <input type="checkbox" className="mt-0.5 h-4 w-4 rounded border-border bg-bg accent-[var(--primary)]" {...register("accept_terms")} />
                <span>
                  I agree to the{" "}
                  <Link to="/terms" className="font-semibold text-primary hover:underline">
                    Terms of Use
                  </Link>{" "}
                  and{" "}
                  <Link to="/privacy" className="font-semibold text-primary hover:underline">
                    Privacy Policy
                  </Link>
                  .
                </span>
              </label>
              {errors.accept_terms ? (
                <p role="alert" className="mt-1 text-xs font-medium text-danger">
                  {errors.accept_terms.message}
                </p>
              ) : null}
            </div>
            <Button type="submit" size="lg" className="w-full" loading={isSubmitting}>
              Create account
            </Button>
          </form>

          <p className="mt-6 text-center text-sm text-muted">
            Already have an account?{" "}
            <Link to={`/login${nextParam ? `?next=${encodeURIComponent(next)}` : ""}`} className="font-semibold text-primary hover:underline">
              Sign in
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
