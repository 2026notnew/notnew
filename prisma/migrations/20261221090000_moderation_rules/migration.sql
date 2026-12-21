-- Review holds from config/moderation-rules.json
ALTER TABLE "QueueItem" ADD COLUMN "ruleId" TEXT;
ALTER TABLE "QueueItem" ADD COLUMN "holdReason" TEXT;
CREATE INDEX "QueueItem_status_ruleId_idx" ON "QueueItem"("status", "ruleId");

-- Who did what, and why
CREATE TABLE "ModerationLog" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actorId" TEXT,
    "actorName" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "itemId" TEXT,
    "url" TEXT,
    "title" TEXT,
    "shop" TEXT,
    "ruleId" TEXT,
    "reason" TEXT,
    "bulkId" TEXT,
    CONSTRAINT "ModerationLog_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ModerationLog_createdAt_idx" ON "ModerationLog"("createdAt");
CREATE INDEX "ModerationLog_action_createdAt_idx" ON "ModerationLog"("action", "createdAt");
CREATE INDEX "ModerationLog_ruleId_idx" ON "ModerationLog"("ruleId");
CREATE INDEX "ModerationLog_itemId_idx" ON "ModerationLog"("itemId");
