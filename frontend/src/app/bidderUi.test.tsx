import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { ToastProvider } from "@/components/ui/Toast";

vi.mock("@/features/auth/AuthProvider", async () => {
  const { makeUser: buildUser } = await import("@/test/fixtures");
  const user = buildUser();
  return {
    useAuth: () => ({
      user,
      isLoading: false,
      isAuthenticated: true,
      isAdmin: false,
      canBid: true,
      login: vi.fn(),
      logout: vi.fn().mockResolvedValue(undefined),
      register: vi.fn(),
      setUser: vi.fn(),
      refreshUser: vi.fn(),
    }),
  };
});

function renderDashboardLayout() {
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={["/dashboard"]}>
        <Routes>
          <Route path="/dashboard" element={<DashboardLayout />}>
            <Route index element={<div>Dashboard overview content</div>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </ToastProvider>,
  );
}

describe("bidder portal prototype visibility (BIDDER_UI)", () => {
  it("shows only core navigation items in the bidder portal", () => {
    renderDashboardLayout();

    const nav = screen.getByRole("navigation", { name: "Dashboard navigation" });
    expect(nav).toHaveTextContent("Overview");
    expect(nav).toHaveTextContent("My Auctions");
    expect(nav).toHaveTextContent("Notifications");

    // Hidden from UI but still implemented as routes/pages
    expect(screen.queryByRole("link", { name: "Bid History" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Won Auctions" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Watchlist" })).not.toBeInTheDocument();

    expect(screen.getByText("Dashboard overview content")).toBeInTheDocument();
    expect(screen.getByText("Bidder dashboard")).toBeInTheDocument();
    expect(screen.getByText("Ayesha Khan")).toBeInTheDocument();
  });

  it("hides the header notification bell (the Notifications page stays in the nav)", () => {
    renderDashboardLayout();
    // Only the sidebar Notifications link exists; the bell would add a second link with the same destination.
    const notificationLinks = screen.getAllByRole("link", { name: /Notifications/i });
    expect(notificationLinks).toHaveLength(1);
    expect(notificationLinks[0]).toHaveAttribute("href", "/dashboard/notifications");
    expect(notificationLinks[0]).toHaveTextContent("Notifications");
  });

  it("does not render admin links for a regular bidder", () => {
    renderDashboardLayout();
    expect(screen.queryByRole("link", { name: "Admin console" })).not.toBeInTheDocument();
  });
});
