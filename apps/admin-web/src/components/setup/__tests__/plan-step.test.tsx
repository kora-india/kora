// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { describe, it, expect, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { DEFAULT_PLANS } from "@/lib/plans";
import { PlanStep } from "../steps/plan-step";
import type { PlanChoice, SavedPayment } from "../setup-model";
import { COMPLETE_SCHOOL, renderWithForm } from "./test-utils";

function renderStep({
  choice = { plan: "PRO", cycle: "MONTHLY" },
  savedPayment = null,
  values = COMPLETE_SCHOOL,
}: {
  choice?: PlanChoice;
  savedPayment?: SavedPayment | null;
  values?: typeof COMPLETE_SCHOOL;
} = {}) {
  const onChoiceChange = vi.fn();
  const onEdit = vi.fn();
  renderWithForm(
    <PlanStep
      plans={DEFAULT_PLANS}
      choice={choice}
      onChoiceChange={onChoiceChange}
      savedPayment={savedPayment}
      onEdit={onEdit}
    />,
    values,
  );
  return { onChoiceChange, onEdit };
}

const planCard = (name: RegExp) =>
  screen.getByRole("radio", { name }).closest("label") as HTMLElement;

describe("PlanStep", () => {
  it("summarises the school before the plans", () => {
    renderStep();
    const summary = screen.getByRole("region", {
      name: "Your school details",
    });
    for (const text of [
      "Delhi Public School",
      "dps-ranchi",
      "CBSE (9-point)",
      "2026–27",
      "3 classes · UKG to Grade 2",
    ]) {
      expect(within(summary).getByText(text)).toBeInTheDocument();
    }
  });

  it("Edit details goes back to the first step", async () => {
    const user = userEvent.setup();
    const { onEdit } = renderStep();
    await user.click(
      screen.getByRole("button", { name: "Edit school details" }),
    );
    expect(onEdit).toHaveBeenCalledWith(1);
  });

  it("offers no free plan, only plans with a trial", () => {
    renderStep();
    expect(
      screen.getAllByRole("radio", { name: /, ₹|coming soon/ }),
    ).toHaveLength(3);
    expect(screen.queryByText(/^Free$/)).not.toBeInTheDocument();
    expect(within(planCard(/^Basic/)).getByText("3 months free")).toBeVisible();
    expect(within(planCard(/^Pro/)).getByText("3 months free")).toBeVisible();
  });

  it("shows the chosen plan as selected and lets another be chosen", async () => {
    const user = userEvent.setup();
    const { onChoiceChange } = renderStep();
    expect(
      screen.getByRole("radio", { name: "Pro, ₹1,999 a month" }),
    ).toBeChecked();
    expect(within(planCard(/^Pro/)).getByText("Pro selected")).toBeVisible();

    await user.click(
      screen.getByRole("radio", { name: "Basic, ₹999 a month" }),
    );
    expect(onChoiceChange).toHaveBeenCalledWith({
      plan: "BASIC",
      cycle: "MONTHLY",
    });
  });

  it("switches to yearly prices", async () => {
    const user = userEvent.setup();
    const { onChoiceChange } = renderStep();
    expect(screen.getByText("Save up to 20%")).toBeVisible();
    await user.click(screen.getByRole("radio", { name: /Yearly/ }));
    expect(onChoiceChange).toHaveBeenCalledWith({
      plan: "PRO",
      cycle: "YEARLY",
    });
  });

  it("prices every plan for the chosen cycle", () => {
    renderStep({ choice: { plan: "BASIC", cycle: "YEARLY" } });
    expect(
      screen.getByRole("radio", { name: "Basic, ₹9,590 a year" }),
    ).toBeChecked();
    expect(
      screen.getByRole("radio", { name: "Pro, ₹19,190 a year" }),
    ).not.toBeChecked();
  });

  it("shows Enterprise as coming soon and can't be chosen", () => {
    renderStep();
    const enterprise = screen.getByRole("radio", {
      name: "Enterprise, coming soon",
    });
    expect(enterprise).toBeDisabled();
    expect(
      within(planCard(/^Enterprise/)).getAllByText("Coming soon"),
    ).not.toHaveLength(0);
  });

  it("marks the most popular plan", () => {
    renderStep();
    expect(within(planCard(/^Pro/)).getByText("Most popular")).toBeVisible();
  });

  it("flags the plan that fits the school and warns about ones that don't", () => {
    renderStep();
    expect(
      within(planCard(/^Pro/)).getByText("Fits your school"),
    ).toBeInTheDocument();
    expect(
      within(planCard(/^Basic/)).getByText(
        "Covers 500 students; you expect 1,500.",
      ),
    ).toBeInTheDocument();
    expect(
      within(planCard(/^Pro/)).queryByText(/you expect/),
    ).not.toBeInTheDocument();
  });

  it("explains AutoPay: UPI where it fits, card or net banking above ₹15,000", () => {
    renderStep();
    expect(
      screen.getByText(/with UPI \(or a card or net banking\)/),
    ).toBeVisible();

    renderStep({ choice: { plan: "PRO", cycle: "YEARLY" } });
    expect(
      screen.getByText(/so this one is paid by card or net banking/),
    ).toBeVisible();
  });

  it("confirms an approved AutoPay instead of offering plans again", () => {
    renderStep({
      savedPayment: {
        plan: "BASIC",
        cycle: "MONTHLY",
        razorpay_subscription_id: "sub_1",
        razorpay_payment_id: "pay_1",
        razorpay_signature: "sig",
      },
    });
    expect(screen.getByRole("status")).toHaveTextContent("AutoPay is set up");
    expect(screen.getByRole("status")).toHaveTextContent(
      "Your Basic trial is ready.",
    );
    expect(
      screen.queryByRole("radio", { name: /Basic/ }),
    ).not.toBeInTheDocument();
  });
});
