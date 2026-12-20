-- CreateEnum
CREATE TYPE "Condition" AS ENUM ('NOS', 'NEW_OPEN_BOX', 'USED_EXCELLENT', 'USED_GOOD', 'USED_FAIR', 'FOR_PARTS', 'UNKNOWN');

-- AlterTable
ALTER TABLE "Find" ADD COLUMN "condition" "Condition" NOT NULL DEFAULT 'UNKNOWN';

-- AlterTable
ALTER TABLE "QueueItem" ADD COLUMN "condition" "Condition" NOT NULL DEFAULT 'UNKNOWN';

-- CreateIndex
CREATE INDEX "Find_status_condition_idx" ON "Find"("status", "condition");
