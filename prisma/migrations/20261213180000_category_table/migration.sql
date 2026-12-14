-- Categories move from the fixed enum into a table with a parent link, so
-- they can be added, nested and renamed as data. Item rows keep their values
-- (the old enum names become Category.key), so every existing slug/URL holds.

-- Columns that used the enum become text holding the same value.
ALTER TABLE "Find" ALTER COLUMN "category" TYPE TEXT USING "category"::text;
ALTER TABLE "QueueItem" ALTER COLUMN "category" TYPE TEXT USING "category"::text;
ALTER TABLE "SavedSearch" ALTER COLUMN "category" TYPE TEXT USING "category"::text;

-- The child-under-category tables from 20261213170000 are replaced by the tree.
DROP TABLE "Subcategory";
DROP TABLE "CategorySuggestion";

-- The enum's name is free once nothing uses it (a table named "Category" needs it).
DROP TYPE "Category";

CREATE TABLE "Category" (
    "key" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "blurb" TEXT NOT NULL DEFAULT '',
    "parentKey" TEXT,
    "theme" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdByName" TEXT,
    CONSTRAINT "Category_pkey" PRIMARY KEY ("key")
);
CREATE UNIQUE INDEX "Category_slug_key" ON "Category"("slug");
CREATE UNIQUE INDEX "Category_theme_key" ON "Category"("theme");
CREATE INDEX "Category_parentKey_idx" ON "Category"("parentKey");
ALTER TABLE "Category" ADD CONSTRAINT "Category_parentKey_fkey" FOREIGN KEY ("parentKey") REFERENCES "Category"("key") ON DELETE SET NULL ON UPDATE CASCADE;

-- Today's categories, same keys and slugs; Posters' two children as real rows.
INSERT INTO "Category" ("key", "slug", "label", "blurb", "parentKey", "sortOrder") VALUES
  ('AUTOMOTIVE', 'automotive', 'Automotive', 'Hot rods, classics, parts, and project cars.', NULL, 10),
  ('CURIOSITIES', 'curiosities', 'Curiosities', 'Odd, wonderful things that don''t fit anywhere else yet.', NULL, 20),
  ('GARAGE_TOOLS', 'garage-tools', 'Garage & Tools', 'Vintage tools, workshop equipment, and shop ephemera.', NULL, 30),
  ('MID_CENTURY_MODERN', 'mid-century-modern', 'Mid-Century Modern', 'Furniture, lighting, and design from the mid-century era.', NULL, 40),
  ('MOTORCYCLES', 'motorcycles', 'Motorcycles', 'Vintage bikes, parts, and two-wheeled curiosities.', NULL, 50),
  ('POSTERS', 'posters', 'Posters', 'Rock, advertising, film and travel posters, and the odd broadside.', NULL, 60),
  ('PETROLIANA', 'petroliana', 'Petroliana', 'Gas station signs, pumps, oil cans, and garage advertising.', NULL, 70),
  ('WATCHES', 'watches', 'Watches', 'Vintage and collectible timepieces.', NULL, 80),
  ('MUSIC', 'music', 'Music', 'Guitars, amps, drums, vintage hi-fi, and records.', NULL, 90),
  ('POSTERS_ROCK', 'rock', 'Rock', 'Concert posters, gig posters and handbills.', 'POSTERS', 10),
  ('POSTERS_ADVERTISING', 'advertising', 'Advertising', 'Travel, product and brand posters made to sell something.', 'POSTERS', 20);

ALTER TABLE "Find" ALTER COLUMN "category" SET DEFAULT 'CURIOSITIES';
ALTER TABLE "QueueItem" ALTER COLUMN "category" SET DEFAULT 'CURIOSITIES';
ALTER TABLE "SavedSearch" ALTER COLUMN "category" SET DEFAULT 'CURIOSITIES';
ALTER TABLE "Find" ADD CONSTRAINT "Find_category_fkey" FOREIGN KEY ("category") REFERENCES "Category"("key") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "QueueItem" ADD CONSTRAINT "QueueItem_category_fkey" FOREIGN KEY ("category") REFERENCES "Category"("key") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SavedSearch" ADD CONSTRAINT "SavedSearch_category_fkey" FOREIGN KEY ("category") REFERENCES "Category"("key") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Suggestions now span categories: one row per theme.
CREATE TABLE "CategorySuggestion" (
    "id" TEXT NOT NULL,
    "theme" TEXT NOT NULL,
    "count" INTEGER NOT NULL,
    "breakdown" TEXT[],
    "examples" TEXT[],
    "status" "SuggestionStatus" NOT NULL DEFAULT 'OPEN',
    "computedAt" TIMESTAMP(3) NOT NULL,
    "decidedAt" TIMESTAMP(3),
    "decidedByName" TEXT,
    "categoryKey" TEXT,
    CONSTRAINT "CategorySuggestion_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CategorySuggestion_theme_key" ON "CategorySuggestion"("theme");
CREATE INDEX "CategorySuggestion_status_idx" ON "CategorySuggestion"("status");

-- Who changed which category, and when.
CREATE TABLE "CategoryLog" (
    "id" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "categoryKey" TEXT,
    "detail" JSONB NOT NULL,
    "actorId" TEXT,
    "actorName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CategoryLog_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CategoryLog_createdAt_idx" ON "CategoryLog"("createdAt");
CREATE INDEX "CategoryLog_categoryKey_idx" ON "CategoryLog"("categoryKey");
