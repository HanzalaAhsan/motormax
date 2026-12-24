import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";

import { AuctionCard } from "@/features/auctions/components/AuctionCard";
import { CountdownTimer } from "@/features/auctions/components/CountdownTimer";
import { makeAuction } from "@/test/fixtures";

vi.mock("@/features/auth/AuthProvider", () => ({
  useAuth: () => ({ isAuthenticated: false, user: null, isLoading: false }),
}));

function renderWithProviders(ui: React.ReactElement) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={queryClient}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);
}

describe("CountdownTimer", () => {
  it("displays days/hours/minutes/seconds remaining using server-corrected time", () => {
    const target = "2026-12-18T15:02:05Z";
    const now = Date.parse("2026-12-18T14:00:00Z");
    render(<CountdownTimer target={target} now={now} status="LIVE" size="md" />);
    expect(screen.getByText("02")).toBeInTheDocument();
    expect(screen.getByText("05")).toBeInTheDocument();
    expect(screen.getByRole("timer")).toHaveAttribute("aria-label", expect.stringContaining("Time remaining"));
  });

  it("shows Finalizing for a live auction once the countdown reaches zero", () => {
    const target = "2026-12-18T15:00:00Z";
    const now = Date.parse("2026-12-18T15:00:01Z");
    render(<CountdownTimer target={target} now={now} status="LIVE" size="lg" />);
    expect(screen.getByText("Finalizing…")).toBeInTheDocument();
    expect(screen.queryByText("00")).not.toBeInTheDocument();
  });

  it("shows Live now for a started auction when used as a start countdown", () => {
    const target = "2026-12-18T15:00:00Z";
    const now = Date.parse("2026-12-18T15:00:05Z");
    render(<CountdownTimer target={target} now={now} status="LIVE" phase="start" />);
    expect(screen.getByText("Live now")).toBeInTheDocument();
  });
});

describe("AuctionCard", () => {
  it("renders vehicle title, live status, current bid and bid count", () => {
    const auction = makeAuction();
    renderWithProviders(<AuctionCard auction={auction} />);
    expect(screen.getByText("2021 Toyota Corolla Altis Grande")).toBeInTheDocument();
    expect(screen.getByText("Live")).toBeInTheDocument();
    expect(screen.getByText("Current bid")).toBeInTheDocument();
    expect(screen.getByText("Rs 5,050,000")).toBeInTheDocument();
    expect(screen.getByText("3 bids")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /View auction/i })).toHaveAttribute("href", `/auctions/${auction.id}`);
    // Watchlist heart buttons are hidden in the prototype bidder UI.
    expect(screen.queryByRole("button", { name: /watchlist/i })).not.toBeInTheDocument();
  });

  it("shows starting price when there are no bids and a start countdown for upcoming auctions", () => {
    const upcoming = makeAuction({
      status: "UPCOMING",
      has_bids: false,
      bids_count: 0,
      starting_price: "2500000.00",
      current_price: "2500000.00",
      minimum_next_bid: "2500000.00",
      start_at: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
      end_at: new Date(Date.now() + 5 * 60 * 60 * 1000).toISOString(),
      effective_end_at: new Date(Date.now() + 5 * 60 * 60 * 1000).toISOString(),
    });
    renderWithProviders(<AuctionCard auction={upcoming} />);
    expect(screen.getByText("Starting price")).toBeInTheDocument();
    expect(screen.getByText("Rs 2,500,000")).toBeInTheDocument();
    expect(screen.getByText("No bids yet")).toBeInTheDocument();
    expect(screen.getByText("Upcoming")).toBeInTheDocument();
    expect(screen.getAllByText(/Starts /).length).toBeGreaterThan(0);
  });

  it("renders final result for past auctions without exposing a winner", () => {
    const past = makeAuction({
      status: "COMPLETED",
      closed_at: new Date().toISOString(),
      result: {
        result_status: "SOLD",
        result_status_display: "Sold",
        final_amount: "5250000.00",
        finalized_at: new Date().toISOString(),
        finalization_reason: "Auction completed.",
      },
    });
    const { container } = renderWithProviders(<AuctionCard auction={past} variant="past" />);
    expect(screen.getByText("Sold")).toBeInTheDocument();
    expect(screen.getByText("Final bid")).toBeInTheDocument();
    expect(screen.getByText("Rs 5,250,000")).toBeInTheDocument();
    expect(container.textContent).not.toContain("Winner");
  });
});
