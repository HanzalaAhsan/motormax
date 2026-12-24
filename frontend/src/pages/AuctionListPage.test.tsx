import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { LiveAuctionsPage } from "@/pages/AuctionListPage";
import { auctionsApi } from "@/features/auctions/api";
import { makeAuction } from "@/test/fixtures";
import type { FilterOptions, Paginated } from "@/types/api";

vi.mock("@/features/auctions/api", () => ({
  auctionsApi: {
    listLive: vi.fn(),
    listUpcoming: vi.fn(),
    listPast: vi.fn(),
    listFeatured: vi.fn(),
    filterOptions: vi.fn(),
    get: vi.fn(),
    bids: vi.fn(),
    join: vi.fn(),
  },
}));

vi.mock("@/features/auth/AuthProvider", () => ({
  useAuth: () => ({ isAuthenticated: false, user: null, isLoading: false }),
}));

const filterOptions: FilterOptions = {
  makes: ["Toyota", "Honda"],
  models: ["Corolla", "Civic"],
  locations: ["Lahore", "Karachi"],
  years: [2022, 2021],
  body_types: [{ value: "sedan", label: "Sedan" }],
  fuel_types: [{ value: "petrol", label: "Petrol" }],
  transmissions: [{ value: "cvt", label: "CVT" }],
};

function page<T>(results: T[], count = results.length): Paginated<T> {
  return { count, page: 1, page_size: 9, total_pages: 1, next: null, previous: null, results };
}

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={["/auctions/live"]}>
        <LiveAuctionsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("LiveAuctionsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(auctionsApi.filterOptions).mockResolvedValue(filterOptions);
  });

  it("renders live auction cards and the result count from the API", async () => {
    vi.mocked(auctionsApi.listLive).mockResolvedValue(page([makeAuction(), makeAuction({ id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", title: "2022 Honda Civic RS" })], 2));
    renderPage();
    expect(await screen.findByText("2021 Toyota Corolla Altis Grande")).toBeInTheDocument();
    expect(screen.getByText("2022 Honda Civic RS")).toBeInTheDocument();
    expect(screen.getByTestId("result-count")).toHaveTextContent("2 auctions found");
  });

  it("shows an empty state and offers to clear filters once a search is active", async () => {
    vi.mocked(auctionsApi.listLive).mockResolvedValue(page([]));
    const user = userEvent.setup();
    renderPage();
    expect(await screen.findByText("No live auctions match your filters")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Clear filters/i })).not.toBeInTheDocument();

    await user.type(screen.getByLabelText(/Search auctions/i), "nothing-matches");
    expect(await screen.findByRole("button", { name: /Clear filters/i })).toBeInTheDocument();
  });

  it("shows an error state with retry when the API fails", async () => {
    vi.mocked(auctionsApi.listLive).mockRejectedValueOnce(new Error("Network down"));
    renderPage();
    expect(await screen.findByText("Couldn't load auctions")).toBeInTheDocument();
    expect(screen.getByText("Network down")).toBeInTheDocument();
    vi.mocked(auctionsApi.listLive).mockResolvedValue(page([makeAuction()]));
    await userEvent.setup().click(screen.getByRole("button", { name: /Try again/i }));
    expect(await screen.findByText("2021 Toyota Corolla Altis Grande")).toBeInTheDocument();
  });

  it("sends search and ordering parameters to the API", async () => {
    vi.mocked(auctionsApi.listLive).mockResolvedValue(page([makeAuction()]));
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("2021 Toyota Corolla Altis Grande");

    await user.type(screen.getByLabelText(/Search auctions/i), "Civic");
    await waitFor(
      () => {
        const calls = vi.mocked(auctionsApi.listLive).mock.calls;
        expect(calls.some(([params]) => params?.q === "Civic")).toBe(true);
      },
      { timeout: 2_000 },
    );

    await user.selectOptions(screen.getByLabelText("Sort auctions"), "highest_bid");
    await waitFor(() => {
      const calls = vi.mocked(auctionsApi.listLive).mock.calls;
      expect(calls.some(([params]) => params?.ordering === "highest_bid")).toBe(true);
    });
  });

  it("applies filters from the filter drawer to the API query", async () => {
    vi.mocked(auctionsApi.listLive).mockResolvedValue(page([makeAuction()]));
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("2021 Toyota Corolla Altis Grande");

    await user.click(screen.getByRole("button", { name: /Open filters/i }));
    const makeSelect = await screen.findByLabelText("Make");
    await waitFor(() => expect(Array.from((makeSelect as HTMLSelectElement).options).some((o) => o.value === "Honda")).toBe(true));
    await user.selectOptions(makeSelect, "Honda");
    await user.click(screen.getByRole("button", { name: /Apply filters/i }));

    await waitFor(() => {
      const calls = vi.mocked(auctionsApi.listLive).mock.calls;
      expect(calls.some(([params]) => params?.make === "Honda")).toBe(true);
    });
  });
});
