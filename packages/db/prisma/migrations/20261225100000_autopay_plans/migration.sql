-- Plans become paid-only with a 3-month trial collected through AutoPay.
-- The Free plan goes: schools and subscriptions on it move to Basic, and its
-- saved settings are dropped. Plans gain a yearly price and a "Coming soon"
-- switch (on for Enterprise), and subscriptions keep their AutoPay mandate.

-- Data first: the enum swap below fails on any row still set to FREE.
UPDATE "schools" SET "plan" = 'BASIC' WHERE "plan" = 'FREE';
UPDATE "subscriptions" SET "plan" = 'BASIC' WHERE "plan" = 'FREE';
UPDATE "subscription_orders" SET "plan" = 'BASIC' WHERE "plan" = 'FREE';
DELETE FROM "plan_limits" WHERE "plan" = 'FREE';
DELETE FROM "plan_configs" WHERE "plan" = 'FREE';

-- CreateEnum
CREATE TYPE "BillingCycle" AS ENUM ('MONTHLY', 'YEARLY');

-- AlterEnum: SubscriptionPlan without FREE
CREATE TYPE "SubscriptionPlan_new" AS ENUM ('BASIC', 'PRO', 'ENTERPRISE');
ALTER TABLE "schools" ALTER COLUMN "plan" DROP DEFAULT;
ALTER TABLE "subscriptions" ALTER COLUMN "plan" DROP DEFAULT;
ALTER TABLE "schools" ALTER COLUMN "plan" TYPE "SubscriptionPlan_new" USING ("plan"::text::"SubscriptionPlan_new");
ALTER TABLE "subscriptions" ALTER COLUMN "plan" TYPE "SubscriptionPlan_new" USING ("plan"::text::"SubscriptionPlan_new");
ALTER TABLE "subscription_orders" ALTER COLUMN "plan" TYPE "SubscriptionPlan_new" USING ("plan"::text::"SubscriptionPlan_new");
ALTER TABLE "plan_limits" ALTER COLUMN "plan" TYPE "SubscriptionPlan_new" USING ("plan"::text::"SubscriptionPlan_new");
ALTER TABLE "plan_configs" ALTER COLUMN "plan" TYPE "SubscriptionPlan_new" USING ("plan"::text::"SubscriptionPlan_new");
ALTER TYPE "SubscriptionPlan" RENAME TO "SubscriptionPlan_old";
ALTER TYPE "SubscriptionPlan_new" RENAME TO "SubscriptionPlan";
DROP TYPE "SubscriptionPlan_old";
ALTER TABLE "schools" ALTER COLUMN "plan" SET DEFAULT 'BASIC';
ALTER TABLE "subscriptions" ALTER COLUMN "plan" SET DEFAULT 'BASIC';

-- AlterTable
ALTER TABLE "plan_configs" ADD COLUMN     "comingSoon" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "yearlyPriceInr" INTEGER;

-- Enterprise opens later; until then it shows as "Coming soon".
UPDATE "plan_configs" SET "comingSoon" = true WHERE "plan" = 'ENTERPRISE';

-- AlterTable
ALTER TABLE "subscription_orders" ADD COLUMN     "billingCycle" "BillingCycle" NOT NULL DEFAULT 'MONTHLY',
ADD COLUMN     "startAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "subscriptions" ADD COLUMN     "billingCycle" "BillingCycle" NOT NULL DEFAULT 'MONTHLY',
ADD COLUMN     "mandateStatus" TEXT,
ADD COLUMN     "razorpaySubscriptionId" TEXT;

-- CreateTable
CREATE TABLE "razorpay_plans" (
    "id" TEXT NOT NULL,
    "keyId" TEXT NOT NULL,
    "plan" "SubscriptionPlan" NOT NULL,
    "billingCycle" "BillingCycle" NOT NULL,
    "amount" INTEGER NOT NULL,
    "razorpayPlanId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "razorpay_plans_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "razorpay_plans_keyId_plan_billingCycle_amount_key" ON "razorpay_plans"("keyId", "plan", "billingCycle", "amount");

-- CreateIndex
CREATE UNIQUE INDEX "subscriptions_razorpaySubscriptionId_key" ON "subscriptions"("razorpaySubscriptionId");
