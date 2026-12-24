import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SignOutButton } from "@/components/layout/SignOutButton";
import { ToastProvider } from "@/components/ui/Toast";
import { AuthProvider, useAuth } from "@/features/auth/AuthProvider";
import { makeUser } from "@/test/fixtures";

const apiMocks = vi.hoisted(() => ({
  me: vi.fn(),
  logout: vi.fn(),
}));

vi.mock("@/features/auth/api", () => ({
  authApi: {
    me: apiMocks.me,
    logout: apiMocks.logout,
    login: vi.fn(),
    register: vi.fn(),
    verifyEmail: vi.fn(),
    resendVerification: vi.fn(),
    forgotPassword: vi.fn(),
    resetPassword: vi.fn(),
    updateProfile: vi.fn(),
  },
}));

function Header() {
  const { user } = useAuth();
  return <header>{user ? `Signed in as ${user.email}` : "Guest header"}</header>;
}

function Dashboard() {
  return (
    <div>
      <SignOutButton />
    </div>
  );
}

describe("AuthProvider logout", () => {
  beforeEach(() => {
    apiMocks.me.mockReset();
    apiMocks.logout.mockReset();
    apiMocks.me.mockResolvedValue(makeUser({ email: "hanzala@example.com" }));
    apiMocks.logout.mockResolvedValue(undefined);
  });

  it("clears the signed-in user from active observers immediately after logout", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const user = userEvent.setup();
    render(
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <AuthProvider>
            <MemoryRouter initialEntries={["/dashboard"]}>
              <Header />
              <Routes>
                <Route path="/dashboard" element={<Dashboard />} />
                <Route path="/" element={<div>Home page</div>} />
              </Routes>
            </MemoryRouter>
          </AuthProvider>
        </ToastProvider>
      </QueryClientProvider>,
    );

    expect(await screen.findByText("Signed in as hanzala@example.com")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Sign out" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Sign out" }));

    expect(apiMocks.logout).toHaveBeenCalledTimes(1);
    expect(await screen.findByText("Home page")).toBeInTheDocument();
    // Header must switch to the guest state right away (no reload needed).
    expect(screen.getByText("Guest header")).toBeInTheDocument();
    expect(screen.queryByText(/Signed in as/)).not.toBeInTheDocument();
    expect(await screen.findByTestId("toast")).toHaveTextContent("You have been signed out.");
  });

  it("treats an already-invalid session (403) as signed out", async () => {
    const { ApiError } = await import("@/lib/api");
    apiMocks.logout.mockRejectedValue(new ApiError("Not authenticated", 403, "PERMISSION_DENIED"));
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const user = userEvent.setup();
    render(
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <AuthProvider>
            <MemoryRouter initialEntries={["/dashboard"]}>
              <Header />
              <Routes>
                <Route path="/dashboard" element={<Dashboard />} />
                <Route path="/" element={<div>Home page</div>} />
              </Routes>
            </MemoryRouter>
          </AuthProvider>
        </ToastProvider>
      </QueryClientProvider>,
    );
    expect(await screen.findByText("Signed in as hanzala@example.com")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Sign out" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Sign out" }));

    expect(await screen.findByTestId("toast")).toHaveTextContent("You have been signed out.");
    expect(screen.getByText("Guest header")).toBeInTheDocument();
  });
});
