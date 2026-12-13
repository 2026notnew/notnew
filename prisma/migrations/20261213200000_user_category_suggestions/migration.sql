-- CreateEnum
CREATE TYPE "UserSuggestionStatus" AS ENUM ('OPEN', 'ACCEPTED', 'MERGED', 'DISMISSED');

-- CreateTable
CREATE TABLE "UserCategorySuggestion" (
    "id" TEXT NOT NULL,
    "findId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "targetKey" TEXT,
    "name" TEXT,
    "parentKey" TEXT,
    "groupKey" TEXT NOT NULL,
    "status" "UserSuggestionStatus" NOT NULL DEFAULT 'OPEN',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMP(3),
    "decidedByName" TEXT,
    "resultKey" TEXT,

    CONSTRAINT "UserCategorySuggestion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "UserCategorySuggestion_status_groupKey_idx" ON "UserCategorySuggestion"("status", "groupKey");

-- CreateIndex
CREATE INDEX "UserCategorySuggestion_userId_createdAt_idx" ON "UserCategorySuggestion"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "UserCategorySuggestion_findId_idx" ON "UserCategorySuggestion"("findId");

-- AddForeignKey
ALTER TABLE "UserCategorySuggestion" ADD CONSTRAINT "UserCategorySuggestion_findId_fkey" FOREIGN KEY ("findId") REFERENCES "Find"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserCategorySuggestion" ADD CONSTRAINT "UserCategorySuggestion_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

