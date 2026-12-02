/**
 * The fee plan: what each class pays for each fee head, and what one student
 * pays once their concessions are applied. Shared by the Fees page, the
 * student's record and the server. Pure functions only.
 *
 * The amounts follow the monthly billing engine
 * (lib/services/fee-generation-service.ts) exactly, so what's shown here is
 * what bills will say.
 */

export type Frequency =
  | "MONTHLY"
  | "QUARTERLY"
  | "HALF_YEARLY"
  | "YEARLY"
  | "ONE_TIME"
  | "CUSTOM";

export const FREQUENCY_OPTIONS: { value: Frequency; label: string }[] = [
  { value: "MONTHLY", label: "Every month" },
  { value: "QUARTERLY", label: "Every 3 months" },
  { value: "HALF_YEARLY", label: "Every 6 months" },
  { value: "YEARLY", label: "Once a year" },
  { value: "ONE_TIME", label: "Once, when a student joins" },
];

const FREQUENCY_ORDER = [
  "MONTHLY",
  "QUARTERLY",
  "HALF_YEARLY",
  "YEARLY",
  "ONE_TIME",
  "CUSTOM",
];

/** Fee heads in the order bills and the fee plan list them: by how often, then name. */
export function compareHeads(
  a: { name: string; frequency: string },
  b: { name: string; frequency: string },
) {
  return (
    FREQUENCY_ORDER.indexOf(a.frequency) -
      FREQUENCY_ORDER.indexOf(b.frequency) || a.name.localeCompare(b.name)
  );
}

/** "Every month", "Once a year"… (CUSTOM heads are only billed by hand). */
export function frequencyLabel(frequency: string) {
  return (
    FREQUENCY_OPTIONS.find((f) => f.value === frequency)?.label ??
    "Only when billed by hand"
  );
}

/** "a month", "a year"… for "₹500 a month". */
export function perLabel(frequency: string) {
  switch (frequency) {
    case "MONTHLY":
      return "a month";
    case "QUARTERLY":
      return "every 3 months";
    case "HALF_YEARLY":
      return "every 6 months";
    case "YEARLY":
      return "a year";
    case "ONE_TIME":
      return "once";
    default:
      return "when billed";
  }
}

interface HeadLike {
  name: string;
  category?: string | null;
}

/**
 * The bus fee head. Bus fares are set per stop in Transport and added to
 * bills by the billing engine, so this head isn't priced in the fee plan.
 * Matches the same heads as findOrCreateTransportComponent.
 */
export const isTransportHead = (c: HeadLike) =>
  c.category?.toUpperCase() === "TRANSPORT" ||
  c.name.trim().toLowerCase() === "transport fee";

/** The late fine head, added by the late-fee job; set under Rules. */
export const isLateFeeHead = (c: HeadLike) =>
  c.category?.toUpperCase() === "LATE_FEE";

/** A head a school prices per class in its fee plan. */
export const isPlanHead = (c: HeadLike) =>
  !isTransportHead(c) && !isLateFeeHead(c);

/** How many times a head is billed in a session of `months` months. */
export function timesPerSession(frequency: string, months = 12) {
  switch (frequency) {
    case "MONTHLY":
      return months;
    case "QUARTERLY":
      return Math.ceil(months / 3);
    case "HALF_YEARLY":
      return Math.ceil(months / 6);
    case "YEARLY":
      return 1;
    default:
      // One-time heads are billed once per student, not each year; custom
      // heads only when billed by hand.
      return 0;
  }
}

/** Calendar months a session covers, counting both ends. */
export function sessionMonths(start: Date | string, end: Date | string) {
  const s = new Date(start);
  const e = new Date(end);
  const months =
    (e.getUTCFullYear() - s.getUTCFullYear()) * 12 +
    (e.getUTCMonth() - s.getUTCMonth()) +
    1;
  return Math.max(1, Math.min(24, months));
}

export interface PlanCell {
  frequency: string;
  amount: number;
}

/** A class's totals: each month, over the session, and once on joining. */
export function planTotals(cells: PlanCell[], months = 12) {
  let monthly = 0;
  let session = 0;
  let once = 0;
  for (const { frequency, amount } of cells) {
    if (!(amount > 0)) continue;
    if (frequency === "MONTHLY") monthly += amount;
    if (frequency === "ONE_TIME") once += amount;
    session += amount * timesPerSession(frequency, months);
  }
  return { monthly, session, once };
}

// --- One student ---------------------------------------------------------------

export interface PlanItem {
  componentId: string;
  name: string;
  frequency: string;
  category?: string | null;
  /** The class's amount for this head. */
  amount: number;
  isActive?: boolean;
}

export interface Concession {
  componentId: string;
  isExempt: boolean;
  discountAmount: number;
  /** A fixed amount that replaces the class's amount. */
  amount: number | null;
}

export interface StudentFeeLine {
  componentId: string;
  name: string;
  frequency: string;
  /** What the class pays; null for a head only this student pays. */
  classAmount: number | null;
  /** What this student pays each time it's billed. */
  amount: number;
  concession: Concession | null;
  /** The bus fare from Transport. */
  isTransport?: boolean;
}

const round = (n: number) => Math.round(n * 100) / 100;

/**
 * What a concession does to a class amount, as the billing engine applies
 * it: exempt pays nothing; a fixed amount replaces the class's amount; a
 * discount comes off whichever amount applies, never below zero.
 */
export function applyConcession(
  classAmount: number | null,
  concession: Concession | null,
) {
  if (concession?.isExempt) return 0;
  let amount =
    concession?.amount !== null && concession?.amount !== undefined
      ? Number(concession.amount)
      : Number(classAmount ?? 0);
  if (concession?.discountAmount) {
    amount = Math.max(0, amount - Number(concession.discountAmount));
  }
  return round(amount);
}

/**
 * Every fee a student is billed: the class's heads with their concessions,
 * heads given to this student only, and the bus fare. Lines paying nothing
 * stay in the list so the reason (an exemption) is visible.
 */
export function studentFeeLines({
  planItems,
  concessions,
  extraHeads = [],
  transportFare = 0,
  transportName = "Transport Fee",
}: {
  planItems: PlanItem[];
  concessions: Concession[];
  /** Heads not in the class plan that a concession charges this student. */
  extraHeads?: Omit<PlanItem, "amount">[];
  transportFare?: number;
  transportName?: string;
}): StudentFeeLine[] {
  const byHead = new Map(concessions.map((c) => [c.componentId, c]));
  const lines: StudentFeeLine[] = [];

  for (const item of planItems) {
    if (item.isActive === false) continue;
    const concession = byHead.get(item.componentId) ?? null;
    lines.push({
      componentId: item.componentId,
      name: item.name,
      frequency: item.frequency,
      classAmount: item.amount,
      amount: applyConcession(item.amount, concession),
      concession,
      // A plan that still prices the bus head replaces the stop fare.
      isTransport: isTransportHead(item) || undefined,
    });
  }

  const inPlan = new Set(planItems.map((i) => i.componentId));
  for (const head of extraHeads) {
    if (inPlan.has(head.componentId) || head.isActive === false) continue;
    const concession = byHead.get(head.componentId);
    // The engine only adds a head outside the plan when it has an amount.
    if (!concession || concession.isExempt || !(Number(concession.amount) > 0))
      continue;
    lines.push({
      componentId: head.componentId,
      name: head.name,
      frequency: head.frequency,
      classAmount: null,
      amount: applyConcession(null, concession),
      concession,
      // An old concession charging the bus head replaces the stop fare.
      isTransport: isTransportHead(head) || undefined,
    });
  }

  if (transportFare > 0 && !lines.some((l) => l.isTransport)) {
    lines.push({
      componentId: "transport",
      name: transportName,
      frequency: "MONTHLY",
      classAmount: null,
      amount: round(transportFare),
      concession: null,
      isTransport: true,
    });
  }
  return lines;
}

/** "₹500 off", "Pays ₹1,500 instead", "Doesn't pay". */
export function describeConcession(
  c: Pick<Concession, "isExempt" | "discountAmount" | "amount">,
  format: (n: number) => string,
) {
  if (c.isExempt) return "Doesn't pay";
  const parts: string[] = [];
  if (c.amount !== null && c.amount !== undefined) {
    parts.push(`Pays ${format(Number(c.amount))}`);
  }
  if (Number(c.discountAmount) > 0) {
    parts.push(`${format(Number(c.discountAmount))} off`);
  }
  return parts.join(", ") || "No change";
}
