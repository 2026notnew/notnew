ALTER TABLE "QueueItem" ADD COLUMN "endsAt" TIMESTAMP(3);
ALTER TABLE "QueueItem" ADD COLUMN "listingFormat" TEXT;
ALTER TABLE "Find" ADD COLUMN "listingFormat" TEXT;
