
-- AlterTable
ALTER TABLE "Find" ADD COLUMN     "featuredAt" TIMESTAMP(3),
ADD COLUMN     "featuredReason" TEXT;

-- AlterTable
ALTER TABLE "QueueItem" ADD COLUMN     "featuredReason" TEXT,
ADD COLUMN     "suggestedFeatured" BOOLEAN NOT NULL DEFAULT false;


-- Finds featured before this kept no date; their listing date stands in.
UPDATE "Find" SET "featuredAt" = "createdAt" WHERE "featured" AND "featuredAt" IS NULL;
