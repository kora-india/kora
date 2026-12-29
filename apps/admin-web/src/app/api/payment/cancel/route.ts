import { NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { auth } from "@schoolos/auth";
import { prisma } from "@schoolos/db";
import { createLogger } from "@schoolos/logger";
import { hasLiveMandate } from "@/lib/mandate";
import {
  RazorpayError,
  cancelRazorpaySubscription,
  razorpayKeys,
} from "@/lib/razorpay";
import { invalidateCache, invalidateSuperAdminCache } from "@/lib/redis";
import { logActivity } from "@/lib/activity";

const logger = createLogger("payment-cancel");

/**
 * Turns off the school's AutoPay. No more charges; the school keeps the trial
 * or paid time it has left, then needs AutoPay again to continue.
 */
export async function POST() {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { role: true, schoolId: true },
    });
    if (user?.role !== "SCHOOL_ADMIN" || !user.schoolId) {
      return NextResponse.json(
        { error: "Only your school admin can turn off AutoPay" },
        { status: 403 },
      );
    }
    const schoolId = user.schoolId;
    const subscription = await prisma.subscription.findUnique({
      where: { schoolId },
      select: { razorpaySubscriptionId: true, mandateStatus: true },
    });
    const subscriptionId = subscription?.razorpaySubscriptionId;
    if (!subscriptionId || !hasLiveMandate(subscription.mandateStatus)) {
      return NextResponse.json(
        { error: "AutoPay is already off" },
        { status: 400 },
      );
    }

    const keys = razorpayKeys();
    if (!keys) {
      return NextResponse.json(
        { error: "Payments aren't set up yet. Please contact support." },
        { status: 500 },
      );
    }
    await cancelRazorpaySubscription(keys, subscriptionId);
    await prisma.subscription.update({
      where: { schoolId },
      data: {
        mandateStatus: "cancelled",
        cancelledAt: new Date(),
        cancelReason: "AutoPay turned off by the school admin",
      },
    });

    await Promise.all([
      invalidateCache(`cache:${schoolId}:school:*`),
      invalidateCache(`cache:${schoolId}:dashboard`),
      invalidateSuperAdminCache(),
    ]);
    await logActivity(session.user, {
      schoolId,
      action: "subscription.autopay_off",
      module: "subscription",
      summary: "Turned off AutoPay",
      entityType: "Subscription",
      entityId: schoolId,
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    logger.error({ err: error }, "Error turning off AutoPay");
    Sentry.captureException(error, {
      tags: { service: "razorpay", action: "cancel-autopay" },
    });
    return NextResponse.json(
      {
        error:
          error instanceof RazorpayError
            ? "Razorpay couldn't turn off AutoPay. Please try again."
            : "We couldn't turn off AutoPay. Please try again.",
      },
      { status: 500 },
    );
  }
}
