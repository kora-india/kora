import { NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { auth } from "@schoolos/auth";
import { prisma } from "@schoolos/db";
import { createLogger } from "@schoolos/logger";
import { z } from "zod";
import { paymentRatelimit, createRateLimitResponse } from "@/lib/ratelimit";
import { getClientIp } from "@/lib/ip";
import { getPlanCatalog } from "@/lib/plan-catalog";
import { isAvailablePlan, planAmountPaise } from "@/lib/plans";
import { isSubdomainAvailable, trialEndFrom } from "@/lib/billing";
import { quoteSwitch } from "@/lib/plan-switch";
import { hasLiveMandate } from "@/lib/mandate";
import {
  RazorpayError,
  createRazorpaySubscription,
  razorpayKeys,
  razorpayPlanFor,
} from "@/lib/razorpay";
import { cancelMandateQuietly } from "@/lib/autopay";

const logger = createLogger("payment-subscribe");

const SubscribeSchema = z.object({
  plan: z.enum(["BASIC", "PRO", "ENTERPRISE"]),
  cycle: z.enum(["MONTHLY", "YEARLY"]).default("MONTHLY"),
  // SETUP: a new school's trial. AUTOPAY: an existing school's mandate.
  purpose: z.enum(["SETUP", "AUTOPAY"]).default("SETUP"),
  // Setup only: checked again here and held for this user during checkout.
  subdomain: z
    .string()
    .min(3)
    .regex(/^[a-z0-9-]+$/)
    .optional(),
  // Upgrades: the amount the billing page showed, in paise.
  expectedCharge: z.number().int().optional(),
});

/**
 * Opens an AutoPay checkout: a Razorpay subscription for the chosen plan and
 * cycle, for the school admin to approve. A new school's first charge comes
 * when its trial ends; an existing school's when its trial or paid time does.
 * Moving to a bigger plan in paid time is charged at approval (plan-switch.ts).
 */
export async function POST(req: Request) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { id: true, role: true, schoolId: true },
    });
    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }
    if (user.role !== "SCHOOL_ADMIN") {
      return NextResponse.json(
        { error: "Only your school admin can set up AutoPay" },
        { status: 403 },
      );
    }

    const parsed = SubscribeSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Choose a plan and how often to pay" },
        { status: 400 },
      );
    }
    const {
      plan: planId,
      cycle,
      purpose,
      subdomain,
      expectedCharge,
    } = parsed.data;

    if (purpose === "SETUP" && user.schoolId !== null) {
      return NextResponse.json(
        { error: "You already have a school" },
        { status: 400 },
      );
    }
    if (purpose === "SETUP" && !subdomain) {
      return NextResponse.json(
        { error: "Choose a school ID first" },
        { status: 400 },
      );
    }
    if (purpose === "AUTOPAY" && user.schoolId === null) {
      return NextResponse.json(
        { error: "Create your school before setting up AutoPay" },
        { status: 400 },
      );
    }

    const plans = await getPlanCatalog();
    const plan = plans[planId];
    if (!isAvailablePlan(plan)) {
      return NextResponse.json(
        { error: `The ${plan.name} plan is coming soon` },
        { status: 400 },
      );
    }

    const limit = await paymentRatelimit.limit(user.id || getClientIp(req));
    if (!limit.success) {
      return createRateLimitResponse(
        limit,
        "Too many tries. Please wait a moment and try again.",
      );
    }

    if (
      purpose === "SETUP" &&
      subdomain &&
      !(await isSubdomainAvailable(subdomain, user.id))
    ) {
      return NextResponse.json(
        { error: "This school ID was just taken. Choose another one." },
        { status: 409 },
      );
    }

    const now = new Date();
    let startAt: Date | null;
    let upfrontAmount: number | null = null;
    if (purpose === "SETUP") {
      startAt = trialEndFrom(now);
    } else {
      const current = await prisma.subscription.findUnique({
        where: { schoolId: user.schoolId! },
      });
      if (
        current &&
        hasLiveMandate(current.mandateStatus) &&
        current.plan === planId &&
        current.billingCycle === cycle
      ) {
        return NextResponse.json(
          { error: "AutoPay is already on for this plan" },
          { status: 400 },
        );
      }
      const quote = quoteSwitch(plans, current, planId, cycle, now);
      if (quote.kind === "yearly-only") {
        return NextResponse.json(
          {
            error: `Your current plan is paid for until ${quote.until.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })}. Choose ${plan.name} yearly to switch now, or pay monthly after that.`,
          },
          { status: 409 },
        );
      }
      if (quote.kind === "unknown") {
        logger.error(
          { schoolId: user.schoolId },
          "Upgrade refused: no record of what the current period cost",
        );
        return NextResponse.json(
          {
            error:
              "We can't see what was paid for your current plan. Please contact support to switch.",
          },
          { status: 409 },
        );
      }
      if (quote.kind === "upgrade") {
        // The page was open while a day passed or a price changed.
        if (expectedCharge !== undefined && expectedCharge !== quote.charge) {
          return NextResponse.json(
            {
              error: "The amount to pay has changed. Check it and try again.",
              code: "AMOUNT_CHANGED",
            },
            { status: 409 },
          );
        }
        upfrontAmount = quote.charge;
        startAt = quote.endsAt;
      } else {
        startAt = quote.startAt;
      }
    }

    const keys = razorpayKeys();
    if (!keys) {
      logger.error("RAZORPAY_KEY_ID or RAZORPAY_KEY_SECRET is not set");
      return NextResponse.json(
        { error: "Payments aren't set up yet. Please contact support." },
        { status: 500 },
      );
    }

    // Checkouts this user opened before and never finished: their mandates
    // would otherwise sit approved, or charge later with no school behind them.
    const stale = await prisma.subscriptionOrder.findMany({
      where: {
        userId: user.id,
        purpose,
        schoolId: purpose === "SETUP" ? null : user.schoolId,
        status: purpose === "SETUP" ? { in: ["PENDING", "PAID"] } : "PENDING",
      },
      select: { id: true, orderId: true },
    });
    if (stale.length > 0) {
      await prisma.subscriptionOrder.updateMany({
        where: { id: { in: stale.map((o) => o.id) } },
        data: { status: "CANCELLED" },
      });
      await Promise.all(stale.map((o) => cancelMandateQuietly(o.orderId)));
    }

    const razorpayPlanId = await razorpayPlanFor(keys, plan, cycle);
    const subscription = await createRazorpaySubscription(keys, {
      razorpayPlanId,
      cycle,
      startAt,
      upfront:
        upfrontAmount === null
          ? null
          : { name: `Switch to Kora ${plan.name}`, amount: upfrontAmount },
      notes: {
        purpose,
        userId: user.id,
        plan: planId,
        cycle,
        ...(user.schoolId ? { schoolId: user.schoolId } : {}),
      },
    });

    const amount = planAmountPaise(plan, cycle);
    await prisma.subscriptionOrder.create({
      data: {
        orderId: subscription.id,
        userId: user.id,
        plan: planId,
        billingCycle: cycle,
        amount,
        upfrontAmount,
        currency: "INR",
        startAt,
        status: "PENDING",
        purpose,
        subdomain: purpose === "SETUP" ? (subdomain ?? null) : null,
        schoolId: purpose === "AUTOPAY" ? user.schoolId : null,
      },
    });

    logger.info(
      { subscriptionId: subscription.id, plan: planId, cycle, purpose },
      "AutoPay checkout opened",
    );
    return NextResponse.json({
      // Checkout must use the same public key ID that created this subscription.
      keyId: keys.keyId,
      subscriptionId: subscription.id,
      plan: planId,
      cycle,
      amount,
      upfrontAmount,
      startAt: startAt?.toISOString() ?? null,
    });
  } catch (error) {
    logger.error({ err: error }, "Error opening AutoPay checkout");
    Sentry.captureException(error, {
      tags: { service: "razorpay", action: "subscribe" },
    });
    const message =
      error instanceof RazorpayError
        ? "Razorpay couldn't start AutoPay. Please try again in a minute."
        : "We couldn't start AutoPay. Please try again.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
