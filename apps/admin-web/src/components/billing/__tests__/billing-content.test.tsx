// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));

import { BillingContent } from "../billing-content";
import { ConfirmProvider } from "@/components/ui/confirm-provider";
import { DEFAULT_PLANS } from "@/lib/plans";

const DAY = 86_400_000;
const inDays = (n: number) => new Date(Date.now() + n * DAY).toISOString();

const status = {
  plan: "BASIC",
  cycle: "YEARLY" as const,
  mandateStatus: "active",
  isTrial: false,
  isPastDue: false,
  isExpired: false,
  daysRemaining: 265,
  trialEndsAt: null,
  periodStart: inDays(-100),
  periodEnd: inDays(265),
  paidAmount: 959_000,
};

const show = (over: Partial<typeof status> = {}) =>
  render(
    <ConfirmProvider>
      <BillingContent
        plans={DEFAULT_PLANS}
        schoolName="Test School"
        canPay
        status={{ ...status, ...over }}
        suggestedPlan={null}
      />
    </ConfirmProvider>,
  );

describe("switching plan in paid time", () => {
  const fetchMock = vi.fn();
  const open = vi.fn();
  beforeEach(() => {
    fetchMock.mockResolvedValue(
      Response.json({ keyId: "k", subscriptionId: "sub_1" }),
    );
    vi.stubGlobal("fetch", fetchMock);
    (window as any).Razorpay = class {
      open = open;
    };
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it("shows what Pro costs now, and pays only after a yes", async () => {
    const user = userEvent.setup();
    show();
    expect(
      screen.getByText(/₹19,190 less ₹6,962 for 265 unused days of Basic/),
    ).toBeInTheDocument();
    const pay = { name: "Pay ₹12,228 & switch to Pro" };
    await user.click(screen.getByRole("button", pay));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("−₹6,962")).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(fetchMock).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", pay));
    await user.click(
      within(await screen.findByRole("dialog")).getByRole("button", {
        name: "Pay ₹12,228",
      }),
    );
    await waitFor(() => expect(open).toHaveBeenCalled());
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      plan: "PRO",
      cycle: "YEARLY",
      purpose: "AUTOPAY",
      expectedCharge: 1_222_800,
    });
  });

  it("holds back Pro monthly until the paid year ends", async () => {
    const user = userEvent.setup();
    show();
    await user.click(screen.getByRole("radio", { name: /monthly/i }));
    expect(
      screen.getByRole("button", { name: "Yearly only for now" }),
    ).toBeDisabled();
    expect(screen.getByText(/Choose yearly to switch now/)).toBeInTheDocument();
    // Basic itself can still move to monthly.
    expect(
      screen.getByRole("button", { name: "Switch to Basic" }),
    ).toBeEnabled();
  });

  it("still switches free during a trial", () => {
    show({
      isTrial: true,
      trialEndsAt: inDays(40) as any,
      paidAmount: null as any,
    });
    expect(screen.getByRole("button", { name: "Switch to Pro" })).toBeEnabled();
  });
});
