-- Additive only: new enum values and nullable columns. Nothing is dropped or rewritten.

-- AlterEnum
ALTER TYPE "Category" ADD VALUE 'CURIOSITIES';

-- AlterEnum
ALTER TYPE "SourceSite" ADD VALUE 'LOVEANTIQUES';
ALTER TYPE "SourceSite" ADD VALUE 'SELLINGANTIQUES';
ALTER TYPE "SourceSite" ADD VALUE 'PAMONO';
ALTER TYPE "SourceSite" ADD VALUE 'METROPOLIS';
ALTER TYPE "SourceSite" ADD VALUE 'POSTERPLUS';
ALTER TYPE "SourceSite" ADD VALUE 'DUSTYGROOVE';
ALTER TYPE "SourceSite" ADD VALUE 'ANALOGSHIFT';
ALTER TYPE "SourceSite" ADD VALUE 'VINTAGEANDRARE';
ALTER TYPE "SourceSite" ADD VALUE 'RAPTIS';
ALTER TYPE "SourceSite" ADD VALUE 'JAPANCAMERAHUNTER';

-- AlterTable
ALTER TABLE "Find" ADD COLUMN "sourceName" TEXT,
ADD COLUMN "theme" TEXT;

-- AlterTable
ALTER TABLE "QueueItem" ADD COLUMN "sourceName" TEXT,
ADD COLUMN "theme" TEXT;

-- CreateIndex
CREATE INDEX "QueueItem_theme_idx" ON "QueueItem"("theme");
CREATE INDEX "Find_theme_idx" ON "Find"("theme");
