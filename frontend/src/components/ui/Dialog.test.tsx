import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { Dialog } from "@/components/ui/Dialog";

describe("Dialog", () => {
  it("renders through a portal on document.body so header ancestors cannot clip it", () => {
    render(
      <div data-testid="blurred-header" style={{ backdropFilter: "blur(8px)" }}>
        <Dialog open onClose={vi.fn()} title="Sign out?" description="Confirm">
          <p>Dialog body</p>
        </Dialog>
      </div>,
    );

    const dialog = screen.getByRole("dialog");
    expect(dialog).toBeInTheDocument();
    expect(screen.getByText("Sign out?")).toBeInTheDocument();
    expect(screen.getByText("Dialog body")).toBeInTheDocument();
    // The dialog must not live inside the ancestor that created the containing block.
    expect(screen.getByTestId("blurred-header")).not.toContainElement(dialog);
    expect(document.body).toContainElement(dialog);
  });

  it("renders nothing when closed", () => {
    render(
      <Dialog open={false} onClose={vi.fn()} title="Hidden">
        <p>Hidden body</p>
      </Dialog>,
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
