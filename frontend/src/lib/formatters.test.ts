import { describe, expect, it } from "vitest";

import { formatCountdownShort, formatMoney, getCountdown, humanize } from "@/lib/formatters";
import { centsToMoney, moneyToCents } from "@/features/bidding/components/BidPanel";

describe("formatMoney", () => {
  it("formats PKR whole amounts with the Rs prefix and grouping", () => {
    expect(formatMoney("5250000.00", "PKR")).toBe("Rs 5,250,000");
    expect(formatMoney("1000000.50", "PKR")).toBe("Rs 1,000,000.50");
    expect(formatMoney(null)).toBe("—");
  });

  it("keeps non-PKR ISO currencies explicit", () => {
    expect(formatMoney("12000", "USD")).toBe("USD 12,000");
  });
});

describe("countdown helpers", () => {
  it("computes remaining parts and expiry from server-provided target", () => {
    const now = Date.parse("2026-12-18T14:00:00Z");
    const countdown = getCountdown("2026-12-18T15:02:03Z", now);
    expect(countdown.expired).toBe(false);
    expect(countdown.hours).toBe(1);
    expect(countdown.minutes).toBe(2);
    expect(countdown.seconds).toBe(3);
    expect(formatCountdownShort("2026-12-18T15:02:03Z", now)).toBe("01:02:03");
  });

  it("clamps at zero when expired", () => {
    const now = Date.parse("2026-12-18T16:00:00Z");
    const countdown = getCountdown("2026-12-18T15:00:00Z", now);
    expect(countdown.expired).toBe(true);
    expect(countdown.totalMs).toBe(0);
    expect(formatCountdownShort("2026-12-18T15:00:00Z", now)).toBe("00:00:00");
  });
});

describe("money parsing for bid input", () => {
  it("parses decimal strings to integer cents without floating point", () => {
    expect(moneyToCents("1000000.00")).toBe(100000000n);
    expect(moneyToCents("1000000.5")).toBe(100000050n);
    expect(centsToMoney(100000050n)).toBe("1000000.50");
  });

  it("rejects malformed amounts", () => {
    expect(moneyToCents("abc")).toBeNull();
    expect(moneyToCents("10.999")).toBeNull();
    expect(moneyToCents("-100")).toBeNull();
    expect(moneyToCents("")).toBeNull();
  });
});

describe("humanize", () => {
  it("labels known acronyms and title-cases values", () => {
    expect(humanize("suv")).toBe("SUV");
    expect(humanize("cvt")).toBe("CVT");
    expect(humanize("automatic")).toBe("Automatic");
  });
});
