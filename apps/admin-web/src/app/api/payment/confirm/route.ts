import { NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { auth } from "@schoolos/auth";
import { prisma } from "@schoolos/db";
import { createLogger } from "@schoolos/logger";
import { z } from "zod";
import { isValidSubscriptionSignature } from "@/lib/razorpay";
import { applyAutopayOrder, cancelMandateQuietly } from "@/lib/autopay";
import { invalidateCache, invalidateSuperAdminCache } from "@/lib/redis";
import { logActivity } from "@/lib/activity";

const logger = createLogger("payment-confirm");

const ConfirmSchema = z.object({
  razorpay_subscription_id: z.string().min(1),
  razorpay_payment_id: z.string().min(1),
  razorpay_signature: z.string().min(1),
});

/**
 * Puts a mandate the school admin just approved on their school (U2). Safe to
 * call twice, and after the webhook has already applied it.
 */
export async function POST(req: Request) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const parsed = ConfirmSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid payment details" },
        { status: 400 },
      );
    }
    const {
      razorpay_subscription_id: subscriptionId,
      razorpay_payment_id: paymentId,
      razorpay_signature: signature,
    } = parsed.data;

    const secret = process.env.RAZORPAY_KEY_SECRET;
    if (!secret) {
      logger.error("RAZORPAY_KEY_SECRET is not set. Failing closed.");
      return NextResponse.json(
        { error: "Payments aren't set up yet. Please contact support." },
        { status: 500 },
      );
    }
    if (
      !isValidSubscriptionSignature(
        paymentId,
        subscriptionId,
        signature,
        secret,
      )
    ) {
      logger.warn({ subscriptionId }, "Invalid AutoPay approval signature");
      return NextResponse.json(
        { error: "We couldn't verify the approval" },
        { status: 400 },
      );
    }

    const order = await prisma.subscriptionOrder.findUnique({
      where: { orderId: subscriptionId },
    });
    if (
      !order ||
      order.purpose !== "AUTOPAY" ||
      order.userId !== session.user.id ||
      !order.schoolId
    ) {
      logger.warn(
        { subscriptionId },
        "AutoPay order not found or not the caller's",
      );
      return NextResponse.json(
        { error: "AutoPay checkout not found" },
        { status: 400 },
      );
    }
    const schoolId = order.schoolId;

    if (order.status !== "PENDING") {
      // The webhook may have applied it first.
      const applied = await prisma.subscription.findFirst({
        where: { schoolId, razorpaySubscriptionId: subscriptionId },
        select: { id: true },
      });
      if (applied)
        return NextResponse.json({ success: true, alreadyApplied: true });
      return NextResponse.json(
        { error: "This AutoPay checkout has expired. Please start again." },
        { status: 400 },
      );
    }

    const { replacedSubscriptionId } = await prisma.$transaction(async (tx) => {
      const claimed = await tx.subscriptionOrder.updateMany({
        where: { id: order.id, status: "PENDING" },
        data: { status: "COMPLETED", paymentId },
      });
      if (claimed.count === 0) throw new Error("ORDER_ALREADY_USED");
      return applyAutopayOrder(tx, order);
    });
    await cancelMandateQuietly(replacedSubscriptionId);

    await Promise.all([
      invalidateCache(`cache:${schoolId}:school:*`),
      invalidateCache(`cache:${schoolId}:dashboard`),
      invalidateSuperAdminCache(),
    ]);
    logger.info(
      { subscriptionId, schoolId, plan: order.plan, cycle: order.billingCycle },
      "AutoPay set up",
    );
    await logActivity(session.user, {
      schoolId,
      action: "subscription.autopay",
      module: "subscription",
      summary: `Set up AutoPay for the ${order.plan} plan, ${order.billingCycle === "YEARLY" ? "yearly" : "monthly"}`,
      entityType: "SubscriptionOrder",
      entityId: order.id,
    });

    return NextResponse.json({ success: true, plan: order.plan });
  } catch (error: any) {
    if (error?.message === "ORDER_ALREADY_USED" || error?.code === "P2002") {
      return NextResponse.json({ success: true, alreadyApplied: true });
    }
    logger.error({ err: error }, "Error confirming AutoPay");
    Sentry.captureException(error, {
      tags: { service: "razorpay", action: "confirm-autopay" },
    });
    return NextResponse.json(
      {
        error:
          "We couldn't finish setting up AutoPay. If money was taken, contact support.",
      },
      { status: 500 },
    );
  }
}
