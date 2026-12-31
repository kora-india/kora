import {
  addMonths,
  getPlan,
  planAmountPaise,
  type BillingCycle,
  type PaidPlanId,
  type PlanCatalog,
} from "@/lib/plans";

/**
 * What it costs a school to change its plan, safe to import anywhere (no
 * server code): the billing page shows it and the subscribe route charges it.
 *
 * A bigger plan is paid for at the switch. The school pays the new plan's
 * price less the unused days of what it has already paid, and a full month or
 * year starts then. A trial, a smaller plan or another cycle of the same plan
 * costs nothing until the current time runs out.
 */

const DAY_MS = 86_400_000;

/** Months one charge pays for. */
export const cycleMonths = (cycle: BillingCycle) =>
  cycle === "YEARLY" ? 12 : 1;

/**
 * Razorpay needs a start comfortably in the future; anything sooner than
 * this is charged at approval instead.
 */
const MIN_DEFERRAL_MS = 15 * 60_000;

/** A paid period longer than this isn't one monthly charge. */
const LONGEST_MONTH_DAYS = 45;

type When = Date | string | null | undefined;

export interface PaidTime {
  plan?: string | null;
  status?: string | null;
  trialEndsAt?: When;
  currentPeriodStart?: When;
  currentPeriodEnd?: When;
  /** What the current paid period is worth, in paise. */
  paidAmount?: number | null;
}

const toDate = (value: When) => (value ? new Date(value) : null);

/**
 * When a new mandate for an existing school should first charge: when its
 * trial or paid time runs out, so nothing is paid twice; null means at once
 * (the school has no time left).
 */
export function autopayStartFor(
  current: Pick<PaidTime, "status" | "trialEndsAt" | "currentPeriodEnd"> | null,
  now = new Date(),
): Date | null {
  const until = toDate(
    current?.status === "TRIAL"
      ? current.trialEndsAt
      : current?.currentPeriodEnd,
  );
  return until && until.getTime() - now.getTime() > MIN_DEFERRAL_MS
    ? until
    : null;
}

export type SwitchQuote =
  /** Costs nothing now; AutoPay first charges at `startAt` (null: at once). */
  | { kind: "later"; startAt: Date | null }
  /** Paid now, in paise. The new period runs until `endsAt`. */
  | {
      kind: "upgrade";
      price: number;
      credit: number;
      unusedDays: number;
      charge: number;
      endsAt: Date;
    }
  /** Monthly isn't offered while time paid for a longer period is left. */
  | { kind: "yearly-only"; until: Date }
  /** There is paid time, but no record of what was paid for it. */
  | { kind: "unknown" };

export function quoteSwitch(
  plans: PlanCatalog,
  current: PaidTime | null,
  planId: PaidPlanId,
  cycle: BillingCycle,
  now = new Date(),
): SwitchQuote {
  const startAt = autopayStartFor(current, now);
  const plan = plans[planId];
  if (
    !current ||
    !startAt ||
    current.status === "TRIAL" ||
    plan.monthlyPriceInr <= getPlan(plans, current.plan).monthlyPriceInr
  ) {
    return { kind: "later", startAt };
  }

  const start = toDate(current.currentPeriodStart);
  if (!start || current.paidAmount == null) return { kind: "unknown" };
  const totalDays = Math.max(
    1,
    Math.round((startAt.getTime() - start.getTime()) / DAY_MS),
  );

  // Back to a plan this period already paid for (Pro, then Basic, then Pro).
  const pricePerDay = Math.min(
    (planAmountPaise(plan, "MONTHLY") * 12) / 365,
    planAmountPaise(plan, "YEARLY") / 365,
  );
  if (current.paidAmount / totalDays >= pricePerDay * 0.99) {
    return { kind: "later", startAt };
  }

  if (cycle === "MONTHLY" && totalDays > LONGEST_MONTH_DAYS) {
    return { kind: "yearly-only", until: startAt };
  }

  const unusedDays = Math.min(
    totalDays,
    Math.ceil((startAt.getTime() - now.getTime()) / DAY_MS),
  );
  const price = planAmountPaise(plan, cycle);
  // Whole rupees, and always at least ₹1 left to charge.
  const credit = Math.min(
    price - 100,
    Math.floor((current.paidAmount * unusedDays) / totalDays / 100) * 100,
  );
  return {
    kind: "upgrade",
    price,
    credit,
    unusedDays,
    charge: price - credit,
    endsAt: addMonths(now, cycleMonths(cycle)),
  };
}
