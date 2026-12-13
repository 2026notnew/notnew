-- Country of origin (ISO 3166-1 alpha-2) for a find; filled by scripts/backfill-country.ts.
ALTER TABLE "Find" ADD COLUMN "country" TEXT;
ALTER TABLE "Find" ADD CONSTRAINT "Find_country_iso" CHECK ("country" IS NULL OR "country" ~ '^[A-Z]{2}$');
UPDATE "Find" f SET "country" = q."country"
  FROM "QueueItem" q WHERE q."findId" = f."id" AND q."country" ~ '^[A-Z]{2}$';
