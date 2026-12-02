-- Each school's own student fields (from the field library or made by the
-- school), and every student's values for them.

-- AlterTable
ALTER TABLE "students" ADD COLUMN     "extraFields" JSONB;

-- CreateTable
CREATE TABLE "student_fields" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "options" TEXT[],
    "required" BOOLEAN NOT NULL DEFAULT false,
    "showInList" BOOLEAN NOT NULL DEFAULT false,
    "position" INTEGER NOT NULL DEFAULT 0,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "student_fields_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "student_fields_schoolId_idx" ON "student_fields"("schoolId");

-- CreateIndex
CREATE UNIQUE INDEX "student_fields_schoolId_key_key" ON "student_fields"("schoolId", "key");

-- AddForeignKey
ALTER TABLE "student_fields" ADD CONSTRAINT "student_fields_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;
