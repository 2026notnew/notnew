-- CreateEnum
CREATE TYPE "AlertFrequency" AS ENUM ('OFF', 'DAILY', 'WEEKLY');

-- AlterTable
ALTER TABLE "UserPreference" ADD COLUMN "alertFrequency" "AlertFrequency" NOT NULL DEFAULT 'OFF',
ADD COLUMN "alertToken" TEXT,
ADD COLUMN "alertLastSentAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "AlertSent" (
    "userId" TEXT NOT NULL,
    "findId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AlertSent_pkey" PRIMARY KEY ("userId","findId","kind")
);

-- CreateIndex
CREATE UNIQUE INDEX "UserPreference_alertToken_key" ON "UserPreference"("alertToken");

-- CreateIndex
CREATE INDEX "AlertSent_findId_idx" ON "AlertSent"("findId");

-- AddForeignKey
ALTER TABLE "AlertSent" ADD CONSTRAINT "AlertSent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AlertSent" ADD CONSTRAINT "AlertSent_findId_fkey" FOREIGN KEY ("findId") REFERENCES "Find"("id") ON DELETE CASCADE ON UPDATE CASCADE;
