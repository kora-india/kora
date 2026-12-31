-- Moving to a bigger plan is paid for at the switch, less the unused part of
-- what the school has already paid. That needs what each paid period cost.

-- AlterTable
ALTER TABLE "subscriptions" ADD COLUMN     "paidAmount" INTEGER;

-- AlterTable
ALTER TABLE "subscription_orders" ADD COLUMN     "upfrontAmount" INTEGER;

-- Schools inside a paid period: add up the payments taken for it. An order
-- with no "startAt" was charged when it was approved. The few minutes allow
-- for the order and the period being saved at slightly different moments.
UPDATE "subscriptions" s
SET "paidAmount" = paid.total
FROM (
  SELECT s2."id", SUM(o."amount")::int AS total
  FROM "subscriptions" s2
  JOIN "subscription_orders" o ON o."schoolId" = s2."schoolId"
  WHERE s2."status" IN ('ACTIVE', 'PAST_DUE')
    AND s2."currentPeriodStart" IS NOT NULL
    AND s2."currentPeriodEnd" IS NOT NULL
    AND o."status" = 'COMPLETED'
    AND o."startAt" IS NULL
    AND o."paymentId" IS NOT NULL
    AND o."updatedAt" >= s2."currentPeriodStart" - INTERVAL '10 minutes'
  GROUP BY s2."id"
) paid
WHERE paid."id" = s."id";
