import { Link } from "react-router-dom";

import { cn } from "@/lib/utils";

export function Logo({ compact = false, className }: { compact?: boolean; className?: string }) {
  return (
    <Link to="/" className={cn("group inline-flex items-center gap-2.5", className)} aria-label="MotorMax Auctions home">
      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/12 ring-1 ring-primary/40 transition group-hover:bg-primary/20">
        <svg viewBox="0 0 32 32" className="h-6 w-6" aria-hidden="true">
          <path d="M4 25V8l6 6.5L16 8v17" fill="none" stroke="#10B981" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M19 25l4.5-17L28 25M20.6 20h5.8" fill="none" stroke="#F3F7F4" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
      {!compact ? (
        <span className="leading-tight">
          <span className="block text-base font-extrabold tracking-tight text-ink">
            Motor<span className="text-primary">Max</span>
          </span>
          <span className="block text-[10px] font-semibold tracking-[0.22em] text-muted uppercase">Live Auctions</span>
        </span>
      ) : null}
    </Link>
  );
}
