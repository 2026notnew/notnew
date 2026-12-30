-- Member-listed items, data model only (docs/member-listings.md). Additive: existing rows keep kind FIND.
ALTER TYPE "SourceSite" ADD VALUE 'MEMBER';
CREATE TYPE "FindKind" AS ENUM ('FIND', 'LISTING');
CREATE TYPE "Delivery" AS ENUM ('LOCAL_PICKUP', 'SHIPS', 'BOTH');
ALTER TABLE "Find" ALTER COLUMN "url" DROP NOT NULL;
ALTER TABLE "Find" ADD COLUMN "kind" "FindKind" NOT NULL DEFAULT 'FIND';
ALTER TABLE "Find" ADD COLUMN "bestOffer" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Find" ADD COLUMN "delivery" "Delivery";
ALTER TABLE "Find" ADD COLUMN "soldAt" TIMESTAMP(3);
CREATE INDEX "Find_kind_status_idx" ON "Find"("kind", "status");
-- A listing never has an outside link; a find always does.
ALTER TABLE "Find" ADD CONSTRAINT "Find_url_by_kind" CHECK (("kind" = 'LISTING' AND "url" IS NULL) OR ("kind" = 'FIND' AND "url" IS NOT NULL));
