import { prisma, type Prisma } from "@schoolos/db";
import { createLogger } from "@schoolos/logger";
import { isPaidPlan, type BillingCycle, type PaidPlanId } from "@/lib/plans";
import { addMonths, cycleMonths } from "@/lib/billing";
import {
  cancelRazorpaySubscription,
  razorpayKeys,
  type RazorpaySubscription,
} from "@/lib/razorpay";
import { invalidateCache, invalidateSuperAdminCache } from "@/lib/redis";
import { SYSTEM_ACTOR, logActivity } from "@/lib/activity";

/**
 * What an approved mandate and Razorpay's later events do to a school's
 * subscription. The school's own row is the record of access: its trial or
 * paid period decides what the school can do, and `mandateStatus` says
 * whether AutoPay will keep it going.
 */

const logger = createLogger("autopay");

type Order = {
  id: string;
  orderId: string;
  plan: PaidPlanId | string;
  billingCycle: BillingCycle;
  startAt: Date | null;
  schoolId: string | null;
};

/**
 * Puts an approved AUTOPAY mandate on its school (inside the caller's
 * transaction). The plan changes at once. A mandate that starts later keeps
 * the school's trial or paid time; one charged at approval starts a paid
 * period now. Returns the mandate it replaces, for the caller to cancel.
 */
export async function applyAutopayOrder(
  tx: Prisma.TransactionClient,
  order: Order,
  now = new Date(),
): Promise<{ replacedSubscriptionId: string | null }> {
  if (!order.schoolId || !isPaidPlan(order.plan)) {
    throw new Error("ORDER_NOT_FOR_A_SCHOOL");
  }
  const schoolId = order.schoolId;
  const current = await tx.subscription.findUnique({ where: { schoolId } });
  const chargedNow = order.startAt === null;
  const keepsTime =
    !chargedNow && current !== null && current.status !== "CANCELLED";

  const data = {
    plan: order.plan,
    billingCycle: order.billingCycle,
    razorpaySubscriptionId: order.orderId,
    mandateStatus: chargedNow ? "active" : "authenticated",
    cancelledAt: null,
    cancelReason: null,
    ...(keepsTime
      ? // A school whose status was ended by hand but still has paid time.
        current.status === "EXPIRED"
        ? { status: "ACTIVE" as const }
        : {}
      : chargedNow
        ? {
            status: "ACTIVE" as const,
            trialEndsAt: null,
            currentPeriodStart: now,
            currentPeriodEnd: addMonths(now, cycleMonths(order.billingCycle)),
          }
        : {
            status: "ACTIVE" as const,
            trialEndsAt: null,
            currentPeriodStart: now,
            currentPeriodEnd: order.startAt,
          }),
  };

  if (current) {
    await tx.subscription.update({ where: { schoolId }, data });
  } else {
    await tx.subscription.create({ data: { schoolId, ...data } });
  }
  await tx.school.update({
    where: { id: schoolId },
    data: { plan: order.plan },
  });

  const replaced = current?.razorpaySubscriptionId;
  return {
    replacedSubscriptionId:
      replaced && replaced !== order.orderId ? replaced : null,
  };
}

/** Stops an old mandate's charges; a failure is logged, not thrown. */
export async function cancelMandateQuietly(subscriptionId: string | null) {
  const keys = razorpayKeys();
  if (!subscriptionId || !keys) return;
  try {
    await cancelRazorpaySubscription(keys, subscriptionId);
  } catch (err) {
    logger.error(
      { err, subscriptionId },
      "Couldn't cancel a replaced AutoPay mandate; cancel it in Razorpay",
    );
  }
}

const fromUnix = (seconds?: number | null) =>
  seconds ? new Date(seconds * 1000) : null;

export interface RazorpayEvent {
  event: string;
  payload?: {
    subscription?: { entity?: RazorpaySubscription };
    payment?: { entity?: { id?: string; amount?: number } };
  };
}

/**
 * Applies one Razorpay webhook event. Only events for a school's current
 * mandate change it; a mandate replaced since is ignored. Safe to receive
 * twice or out of order: a charge only ever moves the paid period forward.
 */
export async function handleRazorpayEvent(
  event: RazorpayEvent,
  now = new Date(),
): Promise<string> {
  if (!event.event?.startsWith("subscription.")) return "ignored";
  const entity = event.payload?.subscription?.entity;
  if (!entity?.id) return "ignored";

  let subscription = await prisma.subscription.findUnique({
    where: { razorpaySubscriptionId: entity.id },
    select: {
      schoolId: true,
      plan: true,
      status: true,
      currentPeriodEnd: true,
      billingCycle: true,
    },
  });

  if (!subscription) {
    const order = await prisma.subscriptionOrder.findUnique({
      where: { orderId: entity.id },
    });
    // Approved in Checkout, but the page never confirmed it: apply it here.
    if (
      order?.purpose === "AUTOPAY" &&
      order.status === "PENDING" &&
      ["authenticated", "active"].includes(entity.status)
    ) {
      const claimed = await prisma.subscriptionOrder.updateMany({
        where: { id: order.id, status: "PENDING" },
        data: { status: "COMPLETED" },
      });
      if (claimed.count > 0) {
        const { replacedSubscriptionId } = await prisma.$transaction((tx) =>
          applyAutopayOrder(tx, order, now),
        );
        await cancelMandateQuietly(replacedSubscriptionId);
        logger.info({ orderId: order.orderId }, "AutoPay applied from webhook");
      }
      subscription = await prisma.subscription.findUnique({
        where: { razorpaySubscriptionId: entity.id },
        select: {
          schoolId: true,
          plan: true,
          status: true,
          currentPeriodEnd: true,
          billingCycle: true,
        },
      });
    }
  }

  if (!subscription) {
    // One of our mandates that no school uses: setup was left unfinished,
    // or the school moved to another mandate. Stop it taking more money.
    if (
      ["subscription.activated", "subscription.charged"].includes(event.event)
    ) {
      const order = await prisma.subscriptionOrder.findUnique({
        where: { orderId: entity.id },
        select: { id: true },
      });
      if (order) {
        await cancelMandateQuietly(entity.id);
        logger.error(
          {
            subscriptionId: entity.id,
            paymentId: event.payload?.payment?.entity?.id,
          },
          "A mandate no school uses was charged; cancelled it. Refund the payment in Razorpay.",
        );
        return "orphan-cancelled";
      }
    }
    return "unknown-subscription";
  }

  const { schoolId } = subscription;
  const status = entity.status;

  if (event.event === "subscription.charged") {
    const start = fromUnix(entity.current_start) ?? now;
    const end =
      fromUnix(entity.current_end) ??
      addMonths(start, cycleMonths(subscription.billingCycle));
    const isNewPeriod =
      subscription.status !== "ACTIVE" ||
      !subscription.currentPeriodEnd ||
      end > subscription.currentPeriodEnd;
    await prisma.subscription.update({
      where: { schoolId },
      data: {
        mandateStatus: status || "active",
        ...(isNewPeriod
          ? {
              status: "ACTIVE",
              trialEndsAt: null,
              currentPeriodStart: start,
              currentPeriodEnd: end,
              cancelledAt: null,
              cancelReason: null,
            }
          : {}),
      },
    });
    if (isNewPeriod) {
      const amount = event.payload?.payment?.entity?.amount;
      await logActivity(SYSTEM_ACTOR, {
        schoolId,
        action: "subscription.payment",
        module: "subscription",
        summary: `AutoPay collected${amount ? ` ₹${(amount / 100).toLocaleString("en-IN")}` : ""} for the ${subscription.plan} plan, now paid until ${end.toISOString().slice(0, 10)}`,
        entityType: "Subscription",
        entityId: schoolId,
      });
    }
  } else if (
    [
      "subscription.cancelled",
      "subscription.completed",
      "subscription.expired",
    ].includes(event.event)
  ) {
    // The school keeps whatever trial or paid time it has left.
    await prisma.subscription.update({
      where: { schoolId },
      data: {
        mandateStatus: status || event.event.slice("subscription.".length),
        cancelledAt: now,
        cancelReason: "AutoPay stopped",
      },
    });
  } else if (status) {
    // authenticated, activated, pending, halted, paused, resumed, updated.
    await prisma.subscription.update({
      where: { schoolId },
      data: { mandateStatus: status },
    });
  }

  await Promise.all([
    invalidateCache(`cache:${schoolId}:school:*`),
    invalidateCache(`cache:${schoolId}:dashboard`),
    invalidateSuperAdminCache(),
  ]);
  return "applied";
}
