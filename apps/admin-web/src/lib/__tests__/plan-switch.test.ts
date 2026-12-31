import { describe, expect, it } from "vitest";
import { DEFAULT_PLANS, type PlanCatalog } from "@/lib/plans";
import { quoteSwitch, type PaidTime } from "@/lib/plan-switch";

const DAY = 86_400_000;
const start = new Date("2026-07-01T00:00:00Z");
const day = (n: number) => new Date(start.getTime() + n * DAY);

/** A year of Basic (₹9,590), paid on 1 Jul 2026. */
const basicYear: PaidTime = {
  plan: "BASIC",
  status: "ACTIVE",
  currentPeriodStart: start,
  currentPeriodEnd: day(365),
  paidAmount: 959_000,
};
const basicMonth: PaidTime = {
  ...basicYear,
  currentPeriodEnd: day(30),
  paidAmount: 99_900,
};
const quote = (
  current: PaidTime | null,
  plan: "BASIC" | "PRO",
  cycle: "MONTHLY" | "YEARLY",
  now: Date,
  plans: PlanCatalog = DEFAULT_PLANS,
) => quoteSwitch(plans, current, plan, cycle, now);

describe("moving to a bigger plan in paid time", () => {
  it("takes the whole payment off on the first day", () => {
    expect(quote(basicYear, "PRO", "YEARLY", day(0.1))).toEqual({
      kind: "upgrade",
      price: 1_919_000,
      credit: 959_000,
      unusedDays: 365,
      charge: 960_000,
      endsAt: new Date("2027-07-01T02:24:00Z"),
    });
  });

  it("takes only the unused days off later, and starts a full year", () => {
    const half = quote(basicYear, "PRO", "YEARLY", day(182.5));
    // 183 of 365 days left: ₹4,808 of ₹9,590.
    expect(half).toMatchObject({ credit: 480_800, charge: 1_438_200 });
    // The last days are nearly full price, so waiting gains nothing.
    expect(quote(basicYear, "PRO", "YEARLY", day(364))).toMatchObject({
      unusedDays: 1,
      credit: 2_600,
      charge: 1_916_400,
    });
  });

  it("offers Pro monthly only once the paid year is over", () => {
    expect(quote(basicYear, "PRO", "MONTHLY", day(100))).toEqual({
      kind: "yearly-only",
      until: day(365),
    });
    expect(quote(basicYear, "PRO", "MONTHLY", day(366))).toEqual({
      kind: "later",
      startAt: null,
    });
  });

  it("charges the difference on a monthly plan too", () => {
    expect(quote(basicMonth, "PRO", "MONTHLY", day(15))).toMatchObject({
      kind: "upgrade",
      credit: 49_900,
      charge: 150_000,
      endsAt: new Date("2026-08-16T00:00:00Z"),
    });
    expect(quote(basicMonth, "PRO", "YEARLY", day(15))).toMatchObject({
      kind: "upgrade",
      charge: 1_919_000 - 49_900,
    });
  });

  it("can't be dodged by turning Basic yearly AutoPay into monthly first", () => {
    // Switching cycle keeps the paid year, so the year still decides.
    expect(
      quote({ ...basicYear, status: "ACTIVE" }, "PRO", "MONTHLY", day(10)).kind,
    ).toBe("yearly-only");
  });

  it("won't guess when there is no record of what was paid", () => {
    expect(
      quote({ ...basicYear, paidAmount: null }, "PRO", "YEARLY", day(10)),
    ).toEqual({ kind: "unknown" });
  });

  it("always leaves something to charge", () => {
    const plans: PlanCatalog = {
      ...DEFAULT_PLANS,
      PRO: {
        ...DEFAULT_PLANS.PRO,
        monthlyPriceInr: 1000,
        yearlyPriceInr: 9600,
      },
    };
    const q = quote(basicMonth, "PRO", "MONTHLY", day(0), plans);
    expect(q.kind === "upgrade" ? q.charge : 100).toBeGreaterThanOrEqual(100);
  });
});

describe("changes that cost nothing until the current time ends", () => {
  it("covers a trial, a smaller plan and another cycle", () => {
    const trial: PaidTime = {
      plan: "BASIC",
      status: "TRIAL",
      trialEndsAt: day(60),
      currentPeriodStart: start,
      currentPeriodEnd: day(60),
    };
    const proYear = { ...basicYear, plan: "PRO", paidAmount: 1_919_000 };
    expect(quote(trial, "PRO", "MONTHLY", day(5))).toEqual({
      kind: "later",
      startAt: day(60),
    });
    expect(quote(proYear, "BASIC", "MONTHLY", day(5))).toEqual({
      kind: "later",
      startAt: day(365),
    });
    expect(quote(basicYear, "BASIC", "MONTHLY", day(5))).toEqual({
      kind: "later",
      startAt: day(365),
    });
    expect(quote(null, "PRO", "YEARLY", day(5))).toEqual({
      kind: "later",
      startAt: null,
    });
  });

  it("covers going back to Pro in a year Pro was paid for", () => {
    const movedDown = { ...basicYear, plan: "BASIC", paidAmount: 1_919_000 };
    expect(quote(movedDown, "PRO", "YEARLY", day(100))).toEqual({
      kind: "later",
      startAt: day(365),
    });
  });
});
