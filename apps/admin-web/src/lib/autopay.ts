import { prisma, type Prisma } from "@schoolos/db";
import { createLogger } from "@schoolos/logger";
import { isPaidPlan, type BillingCycle, type PaidPlanId } from "@/lib/plans";
import { addMonths, cycleMonths } from "@/lib/billing";
import { ENDED_MANDATE_STATES } from "@/lib/mandate";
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
  /** One charge, in paise. */
  amount: number;
  /** An upgrade's charge at approval, in paise; null for everything else. */
  upfrontAmount: number | null;
  startAt: Date | null;
  schoolId: string | null;
};

/**
 * Puts an approved AUTOPAY mandate on its school (inside the caller's
 * transaction). The plan changes at once. A mandate that starts later keeps
 * the school's trial or paid time; one charged at approval, in full or as an
 * upgrade, starts a paid period now. Returns the mandate it replaces, for the
 * caller to cancel.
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
  const upgraded = order.upfrontAmount !== null;
  const keepsTime =
    !chargedNow &&
    !upgraded &&
    current !== null &&
    current.status !== "CANCELLED";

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
            paidAmount: order.amount,
          }
        : {
            status: "ACTIVE" as const,
            trialEndsAt: null,
            currentPeriodStart: now,
            currentPeriodEnd: order.startAt,
            // Worth the full price: the charge plus the credit it used up.
            ...(upgraded ? { paidAmount: order.amount } : {}),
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

const rupees = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN")}`;

/** How the activity log describes an approved mandate. */
export const autopayOrderSummary = (order: Order) =>
  order.upfrontAmount === null
    ? `Set up AutoPay for the ${order.plan} plan, ${order.billingCycle === "YEARLY" ? "yearly" : "monthly"}`
    : `Switched to the ${order.plan} plan, ${order.billingCycle === "YEARLY" ? "yearly" : "monthly"}: paid ${rupees(order.upfrontAmount)} after ${rupees(order.amount - order.upfrontAmount)} off for unused time`;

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
 * twice or out of order: a charge only ever moves the paid period forward,
 * and a mandate that has ended stays ended.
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
      // Claimed and applied together: if either fails, the order stays
      // PENDING and Razorpay's next try applies it.
      const applied = await prisma.$transaction(async (tx) => {
        const claimed = await tx.subscriptionOrder.updateMany({
          where: { id: order.id, status: "PENDING" },
          data: {
            status: "COMPLETED",
            paymentId: event.payload?.payment?.entity?.id,
          },
        });
        return claimed.count > 0 ? applyAutopayOrder(tx, order, now) : null;
      });
      if (applied) {
        await cancelMandateQuietly(applied.replacedSubscriptionId);
        logger.info({ orderId: order.orderId }, "AutoPay applied from webhook");
        if (order.upfrontAmount !== null) {
          await logActivity(SYSTEM_ACTOR, {
            schoolId: order.schoolId!,
            action: "subscription.autopay",
            module: "subscription",
            summary: autopayOrderSummary(order),
            entityType: "SubscriptionOrder",
            entityId: order.id,
          });
        }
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
    const charged = ["subscription.activated", "subscription.charged"].includes(
      event.event,
    );
    if (charged || event.event === "subscription.authenticated") {
      const order = await prisma.subscriptionOrder.findUnique({
        where: { orderId: entity.id },
        select: { status: true, upfrontAmount: true },
      });
      // An upgrade is charged at approval; its checkout was dropped for a
      // newer one just before the payment went through.
      const paidLate =
        order?.status === "CANCELLED" && order.upfrontAmount !== null;
      if (order && (charged || paidLate)) {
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
  // Razorpay may deliver an older event after the one that ended the mandate.
  // Checked by the database itself, so two events at once can't undo it.
  const setMandate = (data: Prisma.SubscriptionUpdateManyMutationInput) =>
    prisma.subscription.updateMany({
      where: {
        schoolId,
        razorpaySubscriptionId: entity.id,
        OR: [
          { mandateStatus: null },
          { mandateStatus: { notIn: ENDED_MANDATE_STATES } },
        ],
      },
      data,
    });

  const order =
    event.event === "subscription.charged"
      ? await prisma.subscriptionOrder.findUnique({
          where: { orderId: entity.id },
          select: { amount: true, upfrontAmount: true },
        })
      : null;

  if (
    event.event === "subscription.charged" &&
    order?.upfrontAmount != null &&
    !entity.current_end
  ) {
    // An upgrade's payment at approval. Its period is already on the school.
    await setMandate({ mandateStatus: status || "authenticated" });
  } else if (event.event === "subscription.charged") {
    const start = fromUnix(entity.current_start) ?? now;
    const end =
      fromUnix(entity.current_end) ??
      addMonths(start, cycleMonths(subscription.billingCycle));
    const isNewPeriod =
      subscription.status !== "ACTIVE" ||
      !subscription.currentPeriodEnd ||
      end > subscription.currentPeriodEnd;
    // The money was taken, so the time counts even if the mandate has ended.
    const newPeriod = prisma.subscription.updateMany({
      where: { schoolId },
      data: {
        status: "ACTIVE",
        trialEndsAt: null,
        currentPeriodStart: start,
        currentPeriodEnd: end,
        paidAmount:
          order?.amount ?? event.payload?.payment?.entity?.amount ?? null,
      },
    });
    const mandate = setMandate({
      mandateStatus: status || "active",
      ...(isNewPeriod ? { cancelledAt: null, cancelReason: null } : {}),
    });
    await prisma.$transaction([...(isNewPeriod ? [newPeriod] : []), mandate]);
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
    await setMandate({
      mandateStatus: event.event.slice("subscription.".length),
      cancelledAt: now,
      cancelReason: "AutoPay stopped",
    });
  } else if (status) {
    // authenticated, activated, pending, halted, paused, resumed, updated.
    await setMandate({ mandateStatus: status });
  }

  await Promise.all([
    invalidateCache(`cache:${schoolId}:school:*`),
    invalidateCache(`cache:${schoolId}:dashboard`),
    invalidateSuperAdminCache(),
  ]);
  return "applied";
}
