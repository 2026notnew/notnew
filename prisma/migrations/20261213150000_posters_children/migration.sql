-- Posters becomes a parent with children. The enum value is renamed in place,
-- so every Rock Posters row is now a Poster without touching the rows; which
-- child(ren) an item is in goes in a text[] filled by scripts/backfill-posters.ts.

-- AlterEnum
ALTER TYPE "Category" RENAME VALUE 'ROCK_POSTERS' TO 'POSTERS';

-- AlterTable
ALTER TABLE "Find" ADD COLUMN "subcategories" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "QueueItem" ADD COLUMN "subcategories" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
