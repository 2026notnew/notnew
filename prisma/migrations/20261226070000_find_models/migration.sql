-- A find can carry several model chips (a Dead poster at the Fillmore is both).
-- "model" stays as the best single match; "models" is the whole list.
-- Undo: ALTER TABLE "Find" DROP COLUMN "models"; ALTER TABLE "QueueItem" DROP COLUMN "models";
ALTER TABLE "Find" ADD COLUMN "models" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "QueueItem" ADD COLUMN "models" TEXT[] DEFAULT ARRAY[]::TEXT[];
UPDATE "Find" SET "models" = ARRAY["model"] WHERE "model" IS NOT NULL;
UPDATE "QueueItem" SET "models" = ARRAY["model"] WHERE "model" IS NOT NULL;
