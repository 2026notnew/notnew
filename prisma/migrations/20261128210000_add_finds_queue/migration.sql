-- CreateEnum
CREATE TYPE "QueueStatus" AS ENUM ('POOL', 'QUEUED', 'APPROVED', 'SKIPPED', 'EXPIRED');

-- AlterTable
ALTER TABLE "Find" ADD COLUMN     "voice" TEXT;

-- AlterTable
ALTER TABLE "SavedSearch" ADD COLUMN     "boostWords" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "excludeWords" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "international" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "QueueItem" (
    "id" TEXT NOT NULL,
    "source" "SourceSite" NOT NULL,
    "externalId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "priceUsd" DOUBLE PRECISION,
    "priceText" TEXT,
    "country" TEXT,
    "abroad" BOOLEAN NOT NULL DEFAULT false,
    "location" TEXT,
    "imageUrl" TEXT NOT NULL,
    "sourceImages" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "category" "Category" NOT NULL,
    "eraYear" INTEGER,
    "listedAt" TIMESTAMP(3),
    "seller" TEXT,
    "favorites" INTEGER,
    "fingerprint" TEXT NOT NULL,
    "score" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "status" "QueueStatus" NOT NULL DEFAULT 'POOL',
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "queuedAt" TIMESTAMP(3),
    "reviewedAt" TIMESTAMP(3),
    "voice" TEXT,
    "searchId" TEXT,
    "findId" TEXT,

    CONSTRAINT "QueueItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "QueueItem_findId_key" ON "QueueItem"("findId");

-- CreateIndex
CREATE INDEX "QueueItem_status_queuedAt_idx" ON "QueueItem"("status", "queuedAt");

-- CreateIndex
CREATE INDEX "QueueItem_fingerprint_idx" ON "QueueItem"("fingerprint");

-- CreateIndex
CREATE INDEX "QueueItem_searchId_status_idx" ON "QueueItem"("searchId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "QueueItem_source_externalId_key" ON "QueueItem"("source", "externalId");

-- AddForeignKey
ALTER TABLE "QueueItem" ADD CONSTRAINT "QueueItem_searchId_fkey" FOREIGN KEY ("searchId") REFERENCES "SavedSearch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QueueItem" ADD CONSTRAINT "QueueItem_findId_fkey" FOREIGN KEY ("findId") REFERENCES "Find"("id") ON DELETE SET NULL ON UPDATE CASCADE;
