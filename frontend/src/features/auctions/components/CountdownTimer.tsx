import { useServerNow } from "@/hooks/useServerNow";
import { getCountdown } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import type { AuctionStatus } from "@/types/api";

interface CountdownTimerProps {
  target: string;
  serverTime?: string | null;
  status?: AuctionStatus;
  phase?: "end" | "start";
  size?: "sm" | "md" | "lg";
  now?: number;
  className?: string;
}

const sizeClasses = {
  sm: { wrapper: "gap-1", cell: "min-w-8 px-1.5 py-1 text-sm", label: "text-[9px]" },
  md: { wrapper: "gap-1.5", cell: "min-w-11 px-2 py-1.5 text-lg", label: "text-[10px]" },
  lg: { wrapper: "gap-2", cell: "min-w-14 px-2.5 py-2 text-2xl sm:text-3xl", label: "text-[10px]" },
};

/**
 * Presentation-only countdown driven by server time. When the timer reaches
 * zero a LIVE auction shows "Finalizing…" until the backend confirms the end.
 */
export function CountdownTimer({ target, serverTime, status, phase = "end", size = "md", now, className }: CountdownTimerProps) {
  const serverNow = useServerNow(serverTime, 250);
  const current = now ?? serverNow;
  const countdown = getCountdown(target, current);
  const classes = sizeClasses[size];

  if (countdown.expired) {
    let text = "Ended";
    if (phase === "start") {
      text = status === "LIVE" ? "Live now" : status === "UPCOMING" ? "Starting soon…" : "Closed";
    } else if (status === "LIVE") {
      text = "Finalizing…";
    } else if (status === "UPCOMING") {
      text = "Starting soon…";
    }
    return (
      <span
        role="timer"
        aria-live="polite"
        className={cn(
          "inline-flex items-center gap-1.5 font-semibold tabular-nums",
          status === "LIVE" ? "animate-pulse text-primary" : "text-muted",
          size === "lg" ? "text-2xl" : size === "sm" ? "text-xs" : "text-base",
          className,
        )}
      >
        {text}
      </span>
    );
  }

  const units: { value: number; label: string }[] = [];
  if (countdown.days > 0) units.push({ value: countdown.days, label: "Days" });
  units.push({ value: countdown.hours, label: "Hrs" }, { value: countdown.minutes, label: "Min" }, { value: countdown.seconds, label: "Sec" });

  return (
    <div
      role="timer"
      aria-label={`Time remaining: ${countdown.days} days ${countdown.hours} hours ${countdown.minutes} minutes ${countdown.seconds} seconds`}
      className={cn("inline-flex items-end tabular-nums", classes.wrapper, className)}
    >
      {units.map((unit, index) => (
        <span key={unit.label} className="inline-flex items-end">
          <span className="flex flex-col items-center">
            <span className={cn("rounded-lg border border-border bg-black/35 text-center font-bold text-ink", classes.cell)}>
              {String(unit.value).padStart(2, "0")}
            </span>
            <span className={cn("mt-1 font-medium tracking-wider text-muted uppercase", classes.label)}>{unit.label}</span>
          </span>
          {index < units.length - 1 ? <span className="px-0.5 pb-4 text-sm font-bold text-muted">:</span> : null}
        </span>
      ))}
    </div>
  );
}
