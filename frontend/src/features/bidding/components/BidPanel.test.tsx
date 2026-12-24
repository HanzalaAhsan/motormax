import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";

import { BidPanel, type BidPanelProps } from "@/features/bidding/components/BidPanel";
import { ApiError } from "@/lib/api";
import { makeAuction, makeAuctionState } from "@/test/fixtures";
import type { BidPlaceResponse } from "@/types/api";

vi.mock("@/features/auth/AuthProvider", () => ({
  useAuth: () => ({ isAuthenticated: true, user: null, isLoading: false }),
}));

function renderPanel(overrides: Partial<BidPanelProps> = {}) {
  const onPlaceBid = vi.fn<(amount: string, key: string) => Promise<BidPlaceResponse>>();
  const props: BidPanelProps = {
    auction: makeAuction(),
    socketStatus: "connected",
    isAuthenticated: true,
    isEmailVerified: true,
    canBid: true,
    myStatus: null,
    onPlaceBid,
    ...overrides,
  };
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <BidPanel {...props} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { onPlaceBid };
}

const acceptedResponse = (): BidPlaceResponse => {
  const state = makeAuctionState({
    current_price: "5100000.00",
    minimum_next_bid: "5150000.00",
    bids_count: 4,
  });
  return {
    bid: {
      id: "44444444-4444-4444-8444-444444444444",
      auction_id: state.auction_id,
      amount: "5100000.00",
      status: "ACCEPTED",
      created_at: new Date().toISOString(),
      display_name: "Bidder***1234",
    },
    auction: state,
    idempotent_replay: false,
    extended: false,
    started: false,
  };
};

describe("BidPanel", () => {
  it("shows current highest bid, minimum next bid and prefilled bid input", () => {
    renderPanel();
    expect(screen.getByTestId("current-price")).toHaveTextContent("Rs 5,050,000");
    expect(screen.getByTestId("minimum-next-bid")).toHaveTextContent("Rs 5,100,000");
    expect(screen.getByTestId("bid-amount")).toHaveValue("5100000.00");
    expect(screen.getByText(/Anti-sniping is on/)).toBeInTheDocument();
  });

  it("blocks bids below the minimum next bid with client validation and does not call the API", async () => {
    const user = userEvent.setup();
    const { onPlaceBid } = renderPanel();
    const input = screen.getByTestId("bid-amount");
    await user.clear(input);
    await user.type(input, "5000000");
    await user.click(screen.getByTestId("place-bid-button"));
    expect(await screen.findByText(/Your bid must be at least 5100000.00/)).toBeInTheDocument();
    expect(onPlaceBid).not.toHaveBeenCalled();
  });

  it("rejects malformed amounts with actionable validation messages", async () => {
    const user = userEvent.setup();
    const { onPlaceBid } = renderPanel();
    const input = screen.getByTestId("bid-amount");
    await user.clear(input);
    await user.type(input, "5100000.999");
    await user.click(screen.getByTestId("place-bid-button"));
    expect(await screen.findByText(/up to 2 decimals/)).toBeInTheDocument();
    expect(onPlaceBid).not.toHaveBeenCalled();
  });

  it("submits a valid bid with an idempotency key and shows acceptance", async () => {
    const user = userEvent.setup();
    const onBidAccepted = vi.fn();
    const { onPlaceBid } = renderPanel({ onBidAccepted });
    onPlaceBid.mockResolvedValue(acceptedResponse());

    await user.click(screen.getByTestId("place-bid-button"));

    await waitFor(() => expect(onPlaceBid).toHaveBeenCalledTimes(1));
    const [amount, key] = onPlaceBid.mock.calls[0];
    expect(amount).toBe("5100000.00");
    expect(key.length).toBeGreaterThan(8);
    expect(await screen.findByText("Bid accepted")).toBeInTheDocument();
    expect(screen.getByTestId("minimum-next-bid")).toHaveTextContent("Rs 5,150,000");
    expect(onBidAccepted).toHaveBeenCalledWith(expect.objectContaining({ idempotent_replay: false }));
  });

  it("shows server rejection details and refreshes the minimum next bid for stale bids", async () => {
    const user = userEvent.setup();
    const { onPlaceBid } = renderPanel();
    onPlaceBid.mockRejectedValue(
      new ApiError("Your bid must be at least PKR 5,200,000.00.", 409, "BID_TOO_LOW", {
        minimum_next_bid: "5200000.00",
        current_price: "5150000.00",
        currency: "PKR",
      }),
    );
    await user.click(screen.getByTestId("place-bid-button"));
    expect(await screen.findByText("Bid not accepted")).toBeInTheDocument();
    expect(screen.getByText(/Your bid must be at least PKR 5,200,000.00/)).toBeInTheDocument();
    expect(screen.getByTestId("minimum-next-bid")).toHaveTextContent("Rs 5,200,000");
    expect(screen.getByTestId("bid-amount")).toHaveValue("5200000.00");
  });

  it("shows the outbid warning when the bidder is no longer leading", () => {
    renderPanel({ myStatus: "OUTBID" });
    expect(screen.getByText("You have been outbid")).toBeInTheDocument();
  });

  it("pauses bidding while the live connection is reconnecting", () => {
    renderPanel({ socketStatus: "reconnecting" });
    expect(screen.getByTestId("place-bid-button")).toBeDisabled();
    expect(screen.getByText(/bidding is paused/)).toBeInTheDocument();
    expect(screen.getByText(/Reconnecting…/)).toBeInTheDocument();
  });

  it("prompts anonymous visitors to sign in instead of showing the bid form", () => {
    renderPanel({ isAuthenticated: false, isEmailVerified: false, canBid: false });
    expect(screen.getByText("Sign in to place a bid")).toBeInTheDocument();
    expect(screen.queryByTestId("bid-amount")).not.toBeInTheDocument();
  });

  it("asks authenticated but unverified users to verify their email", () => {
    renderPanel({ isEmailVerified: false, canBid: false });
    expect(screen.getByText("Verify your email to bid")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Verify or resend email/i })).toBeInTheDocument();
    expect(screen.queryByTestId("bid-amount")).not.toBeInTheDocument();
  });

  it("blocks suspended accounts from seeing the bid form", () => {
    renderPanel({ canBid: false, isEmailVerified: true });
    expect(screen.getByText("Your account cannot bid")).toBeInTheDocument();
    expect(screen.queryByTestId("bid-amount")).not.toBeInTheDocument();
  });

  it("shows result details for an ended auction instead of bid controls", () => {
    renderPanel({
      auction: makeAuction({
        status: "COMPLETED",
        closed_at: new Date().toISOString(),
        result: {
          result_status: "SOLD",
          result_status_display: "Sold",
          final_amount: "5125000.00",
          finalized_at: new Date().toISOString(),
          finalization_reason: "Auction completed.",
        },
      }),
    });
    expect(screen.getByText("Auction ended")).toBeInTheDocument();
    expect(screen.getByText(/Winning bid/)).toBeInTheDocument();
    expect(screen.queryByTestId("bid-amount")).not.toBeInTheDocument();
  });

  it("shows a start countdown for upcoming auctions and hides the watchlist action in the prototype UI", () => {
    const start = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
    renderPanel({
      auction: makeAuction({ status: "UPCOMING", start_at: start, effective_end_at: start }),
      myStatus: null,
    });
    expect(screen.getByText("Auction starts in")).toBeInTheDocument();
    expect(screen.getByText(/Bidding opens at the scheduled start time/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Add to watchlist/i })).not.toBeInTheDocument();
    expect(screen.queryByTestId("bid-amount")).not.toBeInTheDocument();
  });

  it("links the ended-auction hint to notifications without referencing hidden pages", () => {
    renderPanel({
      auction: makeAuction({
        status: "COMPLETED",
        closed_at: new Date().toISOString(),
        result: {
          result_status: "SOLD",
          result_status_display: "Sold",
          final_amount: "5125000.00",
          finalized_at: new Date().toISOString(),
          finalization_reason: "Auction completed.",
        },
      }),
      myStatus: "OUTBID",
    });
    const notificationLink = screen.getByRole("link", { name: "notifications" });
    expect(notificationLink).toHaveAttribute("href", "/dashboard/notifications");
    expect(screen.queryByRole("link", { name: "Won auctions" })).not.toBeInTheDocument();
  });
});
