// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { describe, it, expect, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  ConfirmProvider,
  useConfirmAction,
} from "@/components/ui/confirm-provider";

function Payment({ onPay }: { onPay: () => void }) {
  const confirm = useConfirmAction();
  return (
    <button
      onClick={async () => {
        const ok = await confirm({
          title: "Record this payment?",
          description: "A receipt is made straight away.",
          confirmLabel: "Record payment",
          variant: "default",
          details: [
            { label: "Student", value: "Asha Verma" },
            { label: "Amount", value: "₹3,300" },
          ],
        });
        if (ok) onPay();
      }}
    >
      Pay
    </button>
  );
}

const setup = () => {
  const onPay = vi.fn();
  render(
    <ConfirmProvider>
      <Payment onPay={onPay} />
    </ConfirmProvider>,
  );
  return { onPay, user: userEvent.setup() };
};

describe("confirming an important action", () => {
  it("asks first, showing what will happen", async () => {
    const { user, onPay } = setup();
    await user.click(screen.getByRole("button", { name: "Pay" }));
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByText("Record this payment?"),
    ).toBeInTheDocument();
    expect(within(dialog).getByText("Asha Verma")).toBeInTheDocument();
    expect(within(dialog).getByText("₹3,300")).toBeInTheDocument();
    expect(onPay).not.toHaveBeenCalled();
  });

  it("does nothing when cancelled", async () => {
    const { user, onPay } = setup();
    await user.click(screen.getByRole("button", { name: "Pay" }));
    await user.click(await screen.findByRole("button", { name: "Cancel" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(onPay).not.toHaveBeenCalled();
  });

  it("goes ahead when confirmed", async () => {
    const { user, onPay } = setup();
    await user.click(screen.getByRole("button", { name: "Pay" }));
    await user.click(
      await screen.findByRole("button", { name: "Record payment" }),
    );
    await waitFor(() => expect(onPay).toHaveBeenCalledTimes(1));
  });

  it("does nothing when closed with Escape", async () => {
    const { user, onPay } = setup();
    await user.click(screen.getByRole("button", { name: "Pay" }));
    await screen.findByRole("dialog");
    await user.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(onPay).not.toHaveBeenCalled();
  });
});
