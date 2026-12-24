import type { ComponentPropsWithRef, ReactNode } from "react";

import { cn } from "@/lib/utils";

interface FieldWrapperProps {
  label: string;
  htmlFor?: string;
  error?: string;
  hint?: string;
  required?: boolean;
  children: ReactNode;
  className?: string;
}

export function Field({ label, htmlFor, error, hint, required, children, className }: FieldWrapperProps) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <label htmlFor={htmlFor} className="block text-sm font-medium text-ink">
        {label}
        {required ? <span className="ml-0.5 text-primary">*</span> : null}
      </label>
      {children}
      {hint && !error ? <p className="text-xs text-muted">{hint}</p> : null}
      {error ? (
        <p role="alert" className="text-xs font-medium text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function Input({ className, ...props }: ComponentPropsWithRef<"input">) {
  return <input {...props} className={cn("field-base", className)} />;
}

export function Textarea({ className, ...props }: ComponentPropsWithRef<"textarea">) {
  return <textarea {...props} className={cn("field-base min-h-24 resize-y", className)} />;
}

export function Select({ className, children, ...props }: ComponentPropsWithRef<"select">) {
  return (
    <select {...props} className={cn("field-base", className)}>
      {children}
    </select>
  );
}

export function Checkbox({ className, label, ...props }: ComponentPropsWithRef<"input"> & { label?: ReactNode }) {
  return (
    <label className="inline-flex cursor-pointer items-start gap-2.5 text-sm text-ink">
      <input
        type="checkbox"
        {...props}
        className={cn("mt-0.5 h-4 w-4 rounded border-border bg-bg accent-[var(--primary)]", className)}
      />
      {label ? <span>{label}</span> : null}
    </label>
  );
}
