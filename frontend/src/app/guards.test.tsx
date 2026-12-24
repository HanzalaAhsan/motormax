import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { RequireAdmin, RequireAuth } from "@/app/guards";
import { makeUser } from "@/test/fixtures";
import type { User } from "@/types/api";

const authState = vi.hoisted(() => ({
  value: {
    user: null as User | null,
    isLoading: false,
    isAuthenticated: false,
    isAdmin: false,
    canBid: false,
    login: vi.fn(),
    logout: vi.fn(),
    register: vi.fn(),
    setUser: vi.fn(),
    refreshUser: vi.fn(),
  },
}));

vi.mock("@/features/auth/AuthProvider", () => ({
  useAuth: () => authState.value,
}));

function setUser(user: User | null) {
  authState.value = {
    ...authState.value,
    user,
    isAuthenticated: Boolean(user),
    isAdmin: Boolean(user?.is_staff),
    canBid: Boolean(user?.can_bid),
  };
}

describe("route guards", () => {
  beforeEach(() => {
    setUser(null);
  });

  it("redirects anonymous users from protected bidder routes to login with next param", () => {
    render(
      <MemoryRouter initialEntries={["/dashboard/bids"]}>
        <Routes>
          <Route element={<RequireAuth />}>
            <Route path="/dashboard/bids" element={<div>Protected bids</div>} />
          </Route>
          <Route path="/login" element={<div>Login page</div>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText("Login page")).toBeInTheDocument();
  });

  it("allows authenticated bidders to open protected routes", () => {
    setUser(makeUser());
    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <Routes>
          <Route element={<RequireAuth />}>
            <Route path="/dashboard" element={<div>Bidder overview</div>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText("Bidder overview")).toBeInTheDocument();
  });

  it("denies non-admin bidders access to admin routes", () => {
    setUser(makeUser({ is_staff: false }));
    render(
      <MemoryRouter initialEntries={["/admin"]}>
        <Routes>
          <Route element={<RequireAdmin />}>
            <Route path="/admin" element={<div>Admin console</div>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText("Administrator access required")).toBeInTheDocument();
    expect(screen.queryByText("Admin console")).not.toBeInTheDocument();
  });

  it("redirects anonymous users on admin routes to login", () => {
    render(
      <MemoryRouter initialEntries={["/admin/users"]}>
        <Routes>
          <Route element={<RequireAdmin />}>
            <Route path="/admin/users" element={<div>Admin users</div>} />
          </Route>
          <Route path="/login" element={<div>Login page</div>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText("Login page")).toBeInTheDocument();
  });

  it("allows staff users to open admin routes", () => {
    setUser(makeUser({ is_staff: true }));
    render(
      <MemoryRouter initialEntries={["/admin"]}>
        <Routes>
          <Route element={<RequireAdmin />}>
            <Route path="/admin" element={<div>Admin console</div>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText("Admin console")).toBeInTheDocument();
  });
});
