import crypto from "crypto";
import { prisma } from "@schoolos/db";
import {
  planAmountPaise,
  type BillingCycle,
  type PlanDefinition,
} from "@/lib/plans";

/**
 * Razorpay, for AutoPay: plans, subscriptions (each one a mandate the school
 * approves once, with UPI, a card or net banking) and signature checks.
 *
 * Calls go straight to Razorpay's REST API. RAZORPAY_API_URL points them
 * somewhere else; only the end-to-end tests set it, at their fake Razorpay.
 */

export interface RazorpayKeys {
  keyId: string;
  keySecret: string;
}

/** The API keys, or null when payments aren't set up. */
export function razorpayKeys(): RazorpayKeys | null {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  return keyId && keySecret ? { keyId, keySecret } : null;
}

export class RazorpayError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = "RazorpayError";
  }
}

const apiBase = () =>
  (process.env.RAZORPAY_API_URL || "https://api.razorpay.com/v1").replace(
    /\/$/,
    "",
  );

async function call<T>(
  keys: RazorpayKeys,
  method: "GET" | "POST",
  path: string,
  body?: unknown,
): Promise<T> {
  const auth = Buffer.from(`${keys.keyId}:${keys.keySecret}`).toString(
    "base64",
  );
  const res = await fetch(`${apiBase()}${path}`, {
    method,
    headers: {
      Authorization: `Basic ${auth}`,
      "Content-Type": "application/json",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  });
  const data = (await res.json().catch(() => ({}))) as any;
  if (!res.ok) {
    throw new RazorpayError(
      data?.error?.description || `Razorpay answered ${res.status}`,
      res.status,
      data?.error?.code,
    );
  }
  return data as T;
}

/** Monthly mandates run ten years, yearly ones ten charges. */
export const MANDATE_CHARGES: Record<BillingCycle, number> = {
  MONTHLY: 120,
  YEARLY: 10,
};

/**
 * The Razorpay plan for this plan's current price on `cycle`, made the first
 * time that price is charged. Razorpay plans can't change, so each price
 * gets its own; schools keep paying what they signed up for.
 */
export async function razorpayPlanFor(
  keys: RazorpayKeys,
  plan: PlanDefinition,
  cycle: BillingCycle,
): Promise<string> {
  const amount = planAmountPaise(plan, cycle);
  const where = {
    keyId_plan_billingCycle_amount: {
      keyId: keys.keyId,
      plan: plan.id,
      billingCycle: cycle,
      amount,
    },
  };
  const saved = await prisma.razorpayPlan.findUnique({ where });
  if (saved) return saved.razorpayPlanId;

  const yearly = cycle === "YEARLY";
  const created = await call<{ id: string }>(keys, "POST", "/plans", {
    period: yearly ? "yearly" : "monthly",
    interval: 1,
    item: {
      name: `Kora ${plan.name} (${yearly ? "yearly" : "monthly"})`,
      amount,
      currency: "INR",
      description: plan.tagline,
    },
    notes: { plan: plan.id, cycle },
  });
  // Two first checkouts at once each make a plan; both work, one is kept.
  const row = await prisma.razorpayPlan.upsert({
    where,
    create: {
      keyId: keys.keyId,
      plan: plan.id,
      billingCycle: cycle,
      amount,
      razorpayPlanId: created.id,
    },
    update: {},
  });
  return row.razorpayPlanId;
}

export interface RazorpaySubscription {
  id: string;
  status: string;
  /** Unix seconds. */
  current_start?: number | null;
  current_end?: number | null;
  charge_at?: number | null;
}

/**
 * A subscription for the school admin to approve in Checkout. With
 * `startAt`, approval costs ₹5 (refunded) and the first charge comes then;
 * without it, approval is the first charge. `upfront` is charged at approval
 * instead of the ₹5 and pays for the time until `startAt` (an upgrade).
 */
export function createRazorpaySubscription(
  keys: RazorpayKeys,
  input: {
    razorpayPlanId: string;
    cycle: BillingCycle;
    startAt: Date | null;
    upfront?: { name: string; amount: number } | null;
    notes: Record<string, string>;
  },
) {
  return call<RazorpaySubscription>(keys, "POST", "/subscriptions", {
    plan_id: input.razorpayPlanId,
    // An upfront amount stands in for the first charge.
    total_count: MANDATE_CHARGES[input.cycle] - (input.upfront ? 1 : 0),
    quantity: 1,
    customer_notify: 1,
    ...(input.startAt
      ? { start_at: Math.floor(input.startAt.getTime() / 1000) }
      : {}),
    ...(input.upfront
      ? { addons: [{ item: { ...input.upfront, currency: "INR" } }] }
      : {}),
    notes: input.notes,
  });
}

/** Stops a subscription's charges at once. */
export function cancelRazorpaySubscription(keys: RazorpayKeys, id: string) {
  return call<RazorpaySubscription>(
    keys,
    "POST",
    `/subscriptions/${encodeURIComponent(id)}/cancel`,
    { cancel_at_cycle_end: 0 },
  );
}

const hmac = (secret: string, payload: string) =>
  crypto.createHmac("sha256", secret).update(payload).digest("hex");

/** Constant-time comparison of two hex signatures. */
function sameSignature(expected: string, given: string) {
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(given, "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Checkout's signature after the school admin approves a subscription. */
export const isValidSubscriptionSignature = (
  paymentId: string,
  subscriptionId: string,
  signature: string,
  secret: string,
) => sameSignature(hmac(secret, `${paymentId}|${subscriptionId}`), signature);

/** A webhook's X-Razorpay-Signature, over the raw request body. */
export const isValidWebhookSignature = (
  body: string,
  signature: string,
  secret: string,
) => sameSignature(hmac(secret, body), signature);
