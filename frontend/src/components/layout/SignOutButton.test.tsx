import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SignOutButton } from "@/components/layout/SignOutButton";
import { ToastProvider } from "@/components/ui/Toast";

const logoutMock = vi.hoisted(() => vi.fn());

vi.mock("@/features/auth/AuthProvider", () => ({
  useAuth: () => ({ logout: logoutMock }),
}));

function renderSignOut() {
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={["/dashboard"]}>
        <Routes>
          <Route path="/dashboard" element={<SignOutButton />} />
          <Route path="/" element={<div>Home page</div>} />
        </Routes>
      </MemoryRouter>
    </ToastProvider>,
  );
}

describe("SignOutButton", () => {
  beforeEach(() => {
    logoutMock.mockReset();
    logoutMock.mockResolvedValue(undefined);
  });

  it("asks for confirmation and keeps the user signed in when cancelled", async () => {
    const user = userEvent.setup();
    renderSignOut();

    await user.click(screen.getByRole("button", { name: "Sign out" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Sign out?")).toBeInTheDocument();
    expect(logoutMock).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole("button", { name: "Stay signed in" }));
    expect(logoutMock).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByTestId("toast")).not.toBeInTheDocument();
  });

  it("signs out after confirmation, returns home and shows a confirmation toast", async () => {
    const user = userEvent.setup();
    renderSignOut();

    await user.click(screen.getByRole("button", { name: "Sign out" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Sign out" }));

    expect(logoutMock).toHaveBeenCalledTimes(1);
    expect(await screen.findByText("Home page")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(await screen.findByTestId("toast")).toHaveTextContent("You have been signed out.");
  });

  it("shows an error toast if the logout request fails", async () => {
    logoutMock.mockRejectedValue(new Error("network down"));
    const user = userEvent.setup();
    renderSignOut();

    await user.click(screen.getByRole("button", { name: "Sign out" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Sign out" }));

    expect(await screen.findByTestId("toast")).toHaveTextContent("Couldn't sign out right now. Please try again.");
    expect(await screen.findByText("Home page")).toBeInTheDocument();
  });
});
