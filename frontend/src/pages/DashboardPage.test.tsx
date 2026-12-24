import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { DashboardPage } from "@/pages/DashboardPage";
import { bidderApi } from "@/features/bidder-dashboard/api";

vi.mock("@/features/auth/AuthProvider", async () => {
  const { makeUser } = await import("@/test/fixtures");
  const user = makeUser();
  return {
    AUTH_QUERY_KEY: ["auth", "me"],
    useAuth: () => ({
      user,
      isLoading: false,
      isAuthenticated: true,
      isAdmin: false,
      canBid: true,
      login: vi.fn(),
      logout: vi.fn(),
      register: vi.fn(),
      setUser: vi.fn(),
      refreshUser: vi.fn(),
    }),
  };
});

vi.mock("@/features/bidder-dashboard/api", () => ({
  bidderApi: {
    summary: vi.fn(),
    myAuctions: vi.fn(),
    myBids: vi.fn(),
    myWins: vi.fn(),
  },
}));

function renderDashboard() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("DashboardPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders real summary metrics from the API rather than hardcoded values", async () => {
    vi.mocked(bidderApi.summary).mockResolvedValue({
      auctions_joined: 7,
      active_bids: 4,
      currently_leading: 2,
      outbid: 2,
      won: 3,
      lost: 1,
      watchlist_count: 5,
      unread_notifications: 6,
      total_bids: 19,
      server_time: new Date().toISOString(),
    });
    renderDashboard();
    expect(await screen.findByText("Auctions joined")).toBeInTheDocument();
    const joinedCard = screen.getByText("Auctions joined").closest("a");
    expect(joinedCard).toHaveTextContent("7");
    expect(screen.getByText("Currently leading").closest("a")).toHaveTextContent("2");
    expect(screen.getByText("Won auctions").closest("a")).toHaveTextContent("3");
    // Prototype UI: shortcut cards and profile/preferences form are hidden, not removed from the app.
    expect(screen.queryByText("5 saved auctions")).not.toBeInTheDocument();
    expect(screen.queryByText("6 unread")).not.toBeInTheDocument();
    expect(screen.queryByText("19 total bids")).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Profile & notification preferences" })).not.toBeInTheDocument();
    expect(screen.getByText("Account status")).toBeInTheDocument();
    expect(screen.getByText("How bidding eligibility works")).toBeInTheDocument();
    // Stat cards for hidden pages point at My Auctions instead of dead-ending on hidden screens.
    expect(screen.getByText("Won auctions").closest("a")).toHaveAttribute("href", "/dashboard/auctions");
    expect(screen.getByText("Lost auctions").closest("a")).toHaveAttribute("href", "/dashboard/auctions");
    expect(screen.getByText("Currently leading").closest("a")).toHaveAttribute("href", "/dashboard/auctions");
  });

  it("shows an error state with retry when the summary fails", async () => {
    vi.mocked(bidderApi.summary).mockRejectedValue(new Error("Summary unavailable"));
    renderDashboard();
    expect(await screen.findByText("Couldn't load your dashboard")).toBeInTheDocument();
    expect(screen.getByText("Summary unavailable")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Try again/i })).toBeInTheDocument();
  });
});
