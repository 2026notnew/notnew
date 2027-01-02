ALTER TABLE "Find" ADD COLUMN "lastViewedAt" TIMESTAMP(3);
CREATE INDEX "Find_lastViewedAt_idx" ON "Find"("lastViewedAt");
