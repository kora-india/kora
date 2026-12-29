import { prisma } from "@schoolos/db";
import { addMonths, trialEndFrom, type BillingCycle } from "@/lib/plans";

export { addMonths, trialEndFrom };

/**
 * Subscription billing through AutoPay (U2, U3).
 *
 * A new school chooses a plan and approves a mandate; its trial runs
 * TRIAL_MONTHS and AutoPay charges when it ends. A setup checkout holds its
 * subdomain for the payer, and an approved mandate is recorded at once
 * (status PAID), so if creating the school then fails the same mandate is
 * used again instead of asking for a second one.
 */

/** How long an unfinished checkout keeps its subdomain. */
export const RESERVATION_MINUTES = 30;

/** SETUP: a new school's trial. AUTOPAY: an existing school's mandate. */
export type OrderPurpose = "SETUP" | "AUTOPAY";

/**
 * Whether `userId` may use `subdomain`: no school has it, and no one else
 * holds it with a recent checkout or an approved mandate that hasn't created
 * a school.
 */
export async function isSubdomainAvailable(
  subdomain: string,
  userId: string,
  now = new Date(),
): Promise<boolean> {
  const [school, reservation] = await Promise.all([
    prisma.school.findUnique({ where: { subdomain }, select: { id: true } }),
    prisma.subscriptionOrder.findFirst({
      where: {
        subdomain,
        purpose: "SETUP",
        userId: { not: userId },
        schoolId: null,
        OR: [
          { status: "PAID" },
          {
            status: "PENDING",
            createdAt: {
              gte: new Date(now.getTime() - RESERVATION_MINUTES * 60_000),
            },
          },
        ],
      },
      select: { id: true },
    }),
  ]);
  return !school && !reservation;
}

/** Months one charge pays for. */
export const cycleMonths = (cycle: BillingCycle) =>
  cycle === "YEARLY" ? 12 : 1;

/**
 * Razorpay needs a start comfortably in the future; anything sooner than
 * this is charged at approval instead.
 */
const MIN_DEFERRAL_MS = 15 * 60_000;

/**
 * When a new mandate for an existing school should first charge: when its
 * trial or paid time runs out, so nothing is paid twice; null means at once
 * (the school has no time left).
 */
export function autopayStartFor(
  current: {
    status?: string | null;
    trialEndsAt?: Date | null;
    currentPeriodEnd?: Date | null;
  } | null,
  now = new Date(),
): Date | null {
  const paidUntil =
    current?.status === "TRIAL"
      ? current.trialEndsAt
      : current?.currentPeriodEnd;
  return paidUntil && paidUntil.getTime() - now.getTime() > MIN_DEFERRAL_MS
    ? paidUntil
    : null;
}
