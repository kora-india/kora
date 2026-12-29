/**
 * The plan catalogue (U1). Every price, limit, module and benefit shown to
 * schools, charged at checkout or enforced by the limit and feature checks
 * comes from one catalogue, so the landing page, setup, billing and
 * super-admin screens agree.
 *
 * The super admin edits plans from the Subscriptions page; the server loads
 * the live catalogue with `getPlanCatalog()` (admin-web lib/plan-catalog.ts) and hands
 * it to these helpers. `DEFAULT_PLANS` applies until the first edit.
 */

export type PaidPlanId = "BASIC" | "PRO" | "ENTERPRISE";
/** Every plan is paid; there is no free plan, only a free trial of one. */
export type PlanId = PaidPlanId;

/** How often AutoPay charges the school. */
export type BillingCycle = "MONTHLY" | "YEARLY";
export const BILLING_CYCLES: BillingCycle[] = ["MONTHLY", "YEARLY"];
export const isBillingCycle = (value: unknown): value is BillingCycle =>
  value === "MONTHLY" || value === "YEARLY";

/** Modules a plan has to include before a school can open them. */
export type FeatureKey = "TRANSPORT" | "EXAMS" | "TIMETABLE" | "ANALYTICS";

export const PLAN_MODULES: { key: FeatureKey; label: string }[] = [
  { key: "TRANSPORT", label: "Transport & bus fees" },
  { key: "EXAMS", label: "Exams & report cards" },
  { key: "TIMETABLE", label: "Timetable" },
  { key: "ANALYTICS", label: "Analytics & reports" },
];

export interface PlanLimitsDefinition {
  maxStudents: number;
  maxTeachers: number;
  maxClasses: number;
}

export interface PlanDefinition {
  id: PlanId;
  name: string;
  /** Monthly price in rupees. */
  monthlyPriceInr: number;
  /** Price in rupees for a year paid at once. */
  yearlyPriceInr: number;
  tagline: string;
  /** `Infinity` means unlimited. */
  limits: PlanLimitsDefinition;
  modules: FeatureKey[];
  /** Benefit lines shown wherever the plan is offered. */
  features: string[];
  popular?: boolean;
  /** Shown with a "Coming soon" label; schools can't choose it yet. */
  comingSoon?: boolean;
}

export type PlanCatalog = Record<PlanId, PlanDefinition>;
export type PaidPlanDefinition = PlanDefinition & { id: PaidPlanId };

/**
 * A new school's free trial, on the plan it chose. It starts once the school
 * sets up AutoPay; the first charge comes when the trial ends.
 */
export const TRIAL_MONTHS = 3;
export const TRIAL_LABEL = `${TRIAL_MONTHS}-month free trial`;

/** Same day `months` later, or that month's last day ("31 Jan" + 1 → "28 Feb"). */
export function addMonths(date: Date, months: number): Date {
  const next = new Date(date);
  const day = next.getUTCDate();
  next.setUTCDate(1);
  next.setUTCMonth(next.getUTCMonth() + months);
  const lastDay = new Date(
    Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0),
  ).getUTCDate();
  next.setUTCDate(Math.min(day, lastDay));
  return next;
}

/** When a trial that starts `now` ends, and AutoPay first charges. */
export const trialEndFrom = (now: Date) => addMonths(now, TRIAL_MONTHS);

/** UPI AutoPay can't collect more than this per charge (NPCI's limit). */
export const UPI_AUTOPAY_MAX_INR = 15_000;

/** A year costs this much less than twelve months, unless the super admin sets it. */
export const DEFAULT_YEARLY_DISCOUNT = 0.2;
export const defaultYearlyPrice = (monthlyPriceInr: number) =>
  Math.round(monthlyPriceInr * 12 * (1 - DEFAULT_YEARLY_DISCOUNT));

export const DEFAULT_PLANS: PlanCatalog = {
  BASIC: {
    id: "BASIC",
    name: "Basic",
    monthlyPriceInr: 999,
    yearlyPriceInr: 9590,
    tagline: "For small schools getting started.",
    limits: {
      maxStudents: 500,
      maxTeachers: 20,
      maxClasses: 20,
    },
    modules: ["TRANSPORT"],
    features: [
      "Up to 500 students",
      "Student, staff & attendance management",
      "Fee collection, receipts & dues",
      "Transport routes & bus fees",
      "Notices, homework & expenses",
      "Email support",
    ],
  },
  PRO: {
    id: "PRO",
    name: "Pro",
    monthlyPriceInr: 1999,
    yearlyPriceInr: 19190,
    tagline: "For growing schools that want the full toolkit.",
    popular: true,
    limits: {
      maxStudents: 2000,
      maxTeachers: 100,
      maxClasses: 60,
    },
    modules: ["TRANSPORT", "EXAMS", "TIMETABLE", "ANALYTICS"],
    features: [
      "Up to 2,000 students",
      "Everything in Basic",
      "Exams & report cards",
      "Timetable with AI scheduling",
      "Analytics & financial reports",
      "Priority support",
    ],
  },
  ENTERPRISE: {
    id: "ENTERPRISE",
    name: "Enterprise",
    monthlyPriceInr: 4999,
    yearlyPriceInr: 47990,
    tagline: "For large schools and school groups.",
    comingSoon: true,
    limits: {
      maxStudents: Infinity,
      maxTeachers: Infinity,
      maxClasses: Infinity,
    },
    modules: ["TRANSPORT", "EXAMS", "TIMETABLE", "ANALYTICS"],
    features: [
      "Unlimited students, teachers & classes",
      "Everything in Pro",
      "Help moving data from your old software",
      "Dedicated account manager",
      "Priority phone support",
    ],
  },
};

export const PAID_PLAN_IDS: PaidPlanId[] = ["BASIC", "PRO", "ENTERPRISE"];
export const PLAN_IDS: PlanId[] = PAID_PLAN_IDS;

export const isPlanId = (plan: string): plan is PlanId =>
  (PLAN_IDS as string[]).includes(plan);

export const isPaidPlan = (plan: string): plan is PaidPlanId =>
  (PAID_PLAN_IDS as string[]).includes(plan);

export const getPlan = (
  plans: PlanCatalog,
  plan: string | null | undefined,
): PlanDefinition =>
  (plan && isPlanId(plan) ? plans[plan] : undefined) ?? plans.BASIC;

/** Paid plans from cheapest to dearest. */
export const paidPlansByPrice = (plans: PlanCatalog): PaidPlanDefinition[] =>
  PAID_PLAN_IDS.map((id) => ({ ...plans[id], id })).sort(
    (a, b) => a.monthlyPriceInr - b.monthlyPriceInr,
  );

export const planIncludes = (plan: PlanDefinition, feature: FeatureKey) =>
  plan.modules.includes(feature);

/**
 * The cheapest plan a school can choose that unlocks `feature`, or null when
 * none does ("Coming soon" plans don't count).
 */
export const cheapestPlanWith = (
  plans: PlanCatalog,
  feature: FeatureKey,
): PaidPlanDefinition | null =>
  paidPlansByPrice(plans).find(
    (p) => !p.comingSoon && planIncludes(p, feature),
  ) ?? null;

/** Plans a school can choose now: not marked "Coming soon". */
export const isAvailablePlan = (plan: PlanDefinition) => !plan.comingSoon;

/** What one charge costs in rupees on this cycle. */
export const planPriceInr = (
  plan: PlanDefinition,
  cycle: BillingCycle = "MONTHLY",
) => (cycle === "YEARLY" ? plan.yearlyPriceInr : plan.monthlyPriceInr);

/** "₹1,234" */
export const formatInr = (rupees: number) =>
  `₹${rupees.toLocaleString("en-IN")}`;

/** "₹1,999", or the yearly price for `cycle` "YEARLY". */
export const formatPlanPrice = (
  plan: PlanDefinition,
  cycle: BillingCycle = "MONTHLY",
) => formatInr(planPriceInr(plan, cycle));

/** "month" or "year" */
export const cycleUnit = (cycle: BillingCycle) =>
  cycle === "YEARLY" ? "year" : "month";

/** Whole percent a year saves against twelve monthly charges (0 if none). */
export const yearlySavingPercent = (plan: PlanDefinition) => {
  const twelveMonths = plan.monthlyPriceInr * 12;
  if (twelveMonths <= 0 || plan.yearlyPriceInr >= twelveMonths) return 0;
  return Math.floor((1 - plan.yearlyPriceInr / twelveMonths) * 100);
};

/** The biggest yearly saving among the plans a school can choose. */
export const bestYearlySaving = (plans: PlanCatalog) =>
  Math.max(
    0,
    ...PAID_PLAN_IDS.map((id) => plans[id])
      .filter(isAvailablePlan)
      .map(yearlySavingPercent),
  );

/** Whether UPI AutoPay can collect this charge; if not, card or net banking. */
export const fitsUpiAutopay = (
  plan: PlanDefinition,
  cycle: BillingCycle = "MONTHLY",
) => planPriceInr(plan, cycle) <= UPI_AUTOPAY_MAX_INR;

/** "2,000" or "Unlimited" */
export const formatLimit = (n: number) =>
  Number.isFinite(n) ? n.toLocaleString("en-IN") : "Unlimited";

/** Razorpay amounts are in paise. */
export const planAmountPaise = (
  plan: PlanDefinition,
  cycle: BillingCycle = "MONTHLY",
) => planPriceInr(plan, cycle) * 100;

/** A plan_configs row, as the super admin saved it. */
export interface PlanConfigRow {
  plan: string;
  name: string;
  tagline: string;
  monthlyPriceInr: number;
  /** null until the super admin sets one: 20% off twelve months. */
  yearlyPriceInr: number | null;
  maxStudents: number | null;
  maxTeachers: number | null;
  maxClasses: number | null;
  modules: string[];
  benefits: string[];
  popular: boolean;
  comingSoon: boolean;
}

/** A plan_limits row, from before limits were edited with the plan. */
export interface LegacyLimitRow {
  plan: string;
  maxStudents: number;
  maxTeachers: number;
  maxClasses: number;
}

const MODULE_KEYS: string[] = PLAN_MODULES.map((m) => m.key);
const isFeatureKey = (key: string): key is FeatureKey =>
  MODULE_KEYS.includes(key);

/** The live catalogue: the defaults, with the saved rows applied. */
export function buildPlanCatalog(
  configs: PlanConfigRow[],
  legacyLimits: LegacyLimitRow[] = [],
): PlanCatalog {
  const plans = Object.fromEntries(
    PLAN_IDS.map((id) => [
      id,
      { ...DEFAULT_PLANS[id], limits: { ...DEFAULT_PLANS[id].limits } },
    ]),
  ) as PlanCatalog;

  for (const row of legacyLimits) {
    if (!isPlanId(row.plan)) continue;
    plans[row.plan].limits = {
      maxStudents: row.maxStudents,
      maxTeachers: row.maxTeachers,
      maxClasses: row.maxClasses,
    };
  }

  for (const row of configs) {
    if (!isPlanId(row.plan)) continue;
    plans[row.plan] = {
      id: row.plan,
      name: row.name,
      tagline: row.tagline,
      monthlyPriceInr: row.monthlyPriceInr,
      yearlyPriceInr:
        row.yearlyPriceInr ?? defaultYearlyPrice(row.monthlyPriceInr),
      limits: {
        maxStudents: row.maxStudents ?? Infinity,
        maxTeachers: row.maxTeachers ?? Infinity,
        maxClasses: row.maxClasses ?? Infinity,
      },
      modules: row.modules.filter(isFeatureKey),
      features: row.benefits,
      popular: row.popular,
      comingSoon: row.comingSoon,
    };
  }
  return plans;
}

/**
 * Whether the plan unlocks `feature`, per the live catalogue. A trial runs on
 * the plan the school chose, so it opens that plan's modules and no more.
 * `_status` is kept so callers needn't change.
 */
export function hasFeatureAccess(
  plan: string,
  _status: string,
  feature: FeatureKey,
  plans: PlanCatalog,
): boolean {
  return planIncludes(getPlan(plans, plan), feature);
}
