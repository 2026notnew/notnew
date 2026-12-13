-- Human vs automated. Additive: a new enum and two NOT NULL columns with defaults.

-- CreateEnum
CREATE TYPE "Origin" AS ENUM ('HUMAN', 'AUTOMATED');

-- AlterTable
ALTER TABLE "Find" ADD COLUMN "origin" "Origin" NOT NULL DEFAULT 'HUMAN';

-- AlterTable
ALTER TABLE "QueueItem" ADD COLUMN "origin" "Origin" NOT NULL DEFAULT 'AUTOMATED';

-- CreateIndex
CREATE INDEX "QueueItem_status_origin_queuedAt_idx" ON "QueueItem"("status", "origin", "queuedAt");

-- Backfill. Every queue item so far came from scripts/import-finds.ts or the
-- sourcing run (no site form creates queue items), so the AUTOMATED default
-- is right for all of them. A find is automated if it was approved out of the
-- queue (autoIngested, or a queue item points at it); everything else was
-- entered by a person (the submit form, the admin catalogue tool, the seed).
UPDATE "Find" SET "origin" = 'AUTOMATED'
WHERE "autoIngested" = true
   OR "id" IN (SELECT "findId" FROM "QueueItem" WHERE "findId" IS NOT NULL);
