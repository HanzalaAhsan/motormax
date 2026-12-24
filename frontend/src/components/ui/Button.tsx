import type { ComponentPropsWithRef } from "react";
import { Loader2 } from "lucide-react";

import { cn } from "@/lib/utils";

type Variant = "primary" | "secondary" | "outline" | "ghost" | "danger" | "success";
type Size = "sm" | "md" | "lg";

const variants: Record<Variant, string> = {
  primary: "bg-primary text-[#04130d] hover:bg-primary-hover shadow-[0_1px_0_rgba(255,255,255,0.12)_inset]",
  secondary: "bg-surface-elevated text-ink border border-border hover:border-primary/60 hover:bg-[#1f2b27]",
  outline: "border border-border bg-transparent text-ink hover:border-primary/60 hover:bg-primary/10",
  ghost: "bg-transparent text-muted hover:text-ink hover:bg-white/5",
  danger: "bg-danger/90 text-white hover:bg-danger",
  success: "bg-success/15 text-success border border-success/40 hover:bg-success/25",
};

const sizes: Record<Size, string> = {
  sm: "h-8 px-3 text-xs gap-1.5 rounded-lg",
  md: "h-10 px-4 text-sm gap-2 rounded-[10px]",
  lg: "h-12 px-5 text-sm sm:text-base gap-2 rounded-xl",
};

export interface ButtonProps extends ComponentPropsWithRef<"button"> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
}

export function Button({ className, variant = "primary", size = "md", loading = false, disabled, children, ...props }: ButtonProps) {
  return (
    <button
      {...props}
      disabled={disabled || loading}
      className={cn(
        "inline-flex items-center justify-center font-semibold whitespace-nowrap transition-all duration-150 disabled:cursor-not-allowed disabled:opacity-50 active:scale-[0.99]",
        variants[variant],
        sizes[size],
        className,
      )}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
      {children}
    </button>
  );
}
