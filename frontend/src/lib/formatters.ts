import type { AuctionStatus, BidDerivedStatus, MyAuctionStatus, ResultStatus } from "@/types/api";

export function formatMoney(amount: string | number | null | undefined, currency = "PKR", options?: { decimals?: boolean }): string {
  if (amount === null || amount === undefined || amount === "") return "—";
  const value = typeof amount === "number" ? amount : Number(amount);
  if (Number.isNaN(value)) return "—";
  const hasCents = Math.round((value % 1) * 100) !== 0;
  const showDecimals = options?.decimals ?? hasCents;
  const formatted = new Intl.NumberFormat("en-PK", {
    minimumFractionDigits: showDecimals ? 2 : 0,
    maximumFractionDigits: showDecimals ? 2 : 0,
  }).format(value);
  const prefix = currency === "PKR" ? "Rs" : currency;
  return `${prefix} ${formatted}`;
}

export function formatNumber(value: number | string): string {
  const num = typeof value === "number" ? value : Number(value);
  if (Number.isNaN(num)) return "—";
  return new Intl.NumberFormat("en-PK").format(num);
}

export function formatMileage(km: number | null | undefined): string {
  if (km === null || km === undefined) return "—";
  return `${formatNumber(km)} km`;
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(undefined, { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

export function formatTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
}

export function formatRelative(iso: string | null | undefined, nowMs = Date.now()): string {
  if (!iso) return "—";
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "—";
  const diffSeconds = Math.round((then - nowMs) / 1000);
  const abs = Math.abs(diffSeconds);
  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
  if (abs < 45) return rtf.format(diffSeconds, "second");
  if (abs < 3600) return rtf.format(Math.round(diffSeconds / 60), "minute");
  if (abs < 86400) return rtf.format(Math.round(diffSeconds / 3600), "hour");
  return rtf.format(Math.round(diffSeconds / 86400), "day");
}

export interface CountdownParts {
  totalMs: number;
  expired: boolean;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
}

export function getCountdown(endsAt: string, nowMs: number): CountdownParts {
  const target = new Date(endsAt).getTime();
  const totalMs = Number.isNaN(target) ? 0 : Math.max(0, target - nowMs);
  const totalSeconds = Math.floor(totalMs / 1000);
  return {
    totalMs,
    expired: totalMs <= 0,
    days: Math.floor(totalSeconds / 86400),
    hours: Math.floor((totalSeconds % 86400) / 3600),
    minutes: Math.floor((totalSeconds % 3600) / 60),
    seconds: totalSeconds % 60,
  };
}

export function formatCountdownShort(endsAt: string, nowMs: number): string {
  const c = getCountdown(endsAt, nowMs);
  if (c.expired) return "00:00:00";
  const pad = (n: number) => String(n).padStart(2, "0");
  if (c.days > 0) return `${c.days}d ${pad(c.hours)}:${pad(c.minutes)}:${pad(c.seconds)}`;
  return `${pad(c.hours)}:${pad(c.minutes)}:${pad(c.seconds)}`;
}

export function formatPercentage(part: number, whole: number): string {
  if (!whole) return "0%";
  return `${Math.round((part / whole) * 100)}%`;
}

export const AUCTION_STATUS_LABELS: Record<AuctionStatus, string> = {
  DRAFT: "Draft",
  UPCOMING: "Upcoming",
  LIVE: "Live",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
  UNSOLD: "Unsold",
};

export const RESULT_STATUS_LABELS: Record<ResultStatus, string> = {
  SOLD: "Sold",
  UNSOLD_NO_BIDS: "No qualifying sale",
  UNSOLD_RESERVE_NOT_MET: "No qualifying sale · reserve not met",
  CANCELLED: "Cancelled",
};

export const MY_STATUS_LABELS: Record<MyAuctionStatus, string> = {
  JOINED: "Joined",
  LEADING: "Leading",
  OUTBID: "Outbid",
  UPCOMING: "Upcoming",
  WON: "Won",
  LOST: "Lost",
  CANCELLED: "Cancelled",
  NOT_SOLD: "Not sold",
};

export const BID_STATUS_LABELS: Record<BidDerivedStatus, string> = {
  LEADING: "Leading",
  OUTBID: "Outbid",
  WON: "Won",
  LOST: "Lost",
  NOT_SOLD: "Not sold",
  CANCELLED: "Cancelled",
  ENDED: "Ended",
  DRAFT: "Draft",
  UPCOMING: "Upcoming",
  LIVE: "Live",
  COMPLETED: "Completed",
  UNSOLD: "Unsold",
};

const LABEL_OVERRIDES: Record<string, string> = {
  suv: "SUV",
  cvt: "CVT",
  dct: "DCT",
  cng: "CNG",
  lpg: "LPG",
};

export function humanize(value: string | null | undefined): string {
  if (!value) return "—";
  if (LABEL_OVERRIDES[value.toLowerCase()]) return LABEL_OVERRIDES[value.toLowerCase()];
  return value
    .split(/[_-]/)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function toDateTimeLocalValue(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function fromDateTimeLocalValue(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString();
}
