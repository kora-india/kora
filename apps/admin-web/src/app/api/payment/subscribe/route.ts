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
import {
  autopayStartFor,
  isSubdomainAvailable,
  trialEndFrom,
} from "@/lib/billing";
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
});

/**
 * Opens an AutoPay checkout: a Razorpay subscription for the chosen plan and
 * cycle, for the school admin to approve. A new school's first charge comes
 * when its trial ends; an existing school's when its trial or paid time does.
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
    const { plan: planId, cycle, purpose, subdomain } = parsed.data;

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

    const plan = (await getPlanCatalog())[planId];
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
      startAt = autopayStartFor(current, now);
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
