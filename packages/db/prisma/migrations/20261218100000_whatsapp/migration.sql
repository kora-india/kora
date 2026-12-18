-- CreateEnum
CREATE TYPE "WhatsAppKind" AS ENUM ('FEE_RECEIPT', 'FEE_DUE', 'FEE_OVERDUE', 'ABSENT');

-- CreateEnum
CREATE TYPE "WhatsAppStatus" AS ENUM ('QUEUED', 'SENDING', 'SENT', 'DELIVERED', 'READ', 'FAILED', 'SKIPPED');

-- AlterTable
ALTER TABLE "schools" ADD COLUMN     "waAbsenceAlerts" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "waDueReminders" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "waOverdueReminders" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "waReceipts" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "whatsapp_messages" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "studentId" TEXT,
    "kind" "WhatsAppKind" NOT NULL,
    "toPhone" TEXT NOT NULL,
    "template" TEXT NOT NULL,
    "params" JSONB NOT NULL,
    "status" "WhatsAppStatus" NOT NULL DEFAULT 'QUEUED',
    "dedupeKey" TEXT NOT NULL,
    "providerId" TEXT,
    "error" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "sentAt" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),
    "readAt" TIMESTAMP(3),

    CONSTRAINT "whatsapp_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "whatsapp_opt_outs" (
    "phone" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "whatsapp_opt_outs_pkey" PRIMARY KEY ("phone")
);

-- CreateIndex
CREATE UNIQUE INDEX "whatsapp_messages_providerId_key" ON "whatsapp_messages"("providerId");

-- CreateIndex
CREATE INDEX "whatsapp_messages_schoolId_createdAt_idx" ON "whatsapp_messages"("schoolId", "createdAt");

-- CreateIndex
CREATE INDEX "whatsapp_messages_status_createdAt_idx" ON "whatsapp_messages"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "whatsapp_messages_schoolId_dedupeKey_key" ON "whatsapp_messages"("schoolId", "dedupeKey");

-- AddForeignKey
ALTER TABLE "whatsapp_messages" ADD CONSTRAINT "whatsapp_messages_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

