-- Which filter row a model chip sits in (Music posters: Model / Subject / Maker). Null keeps the single row.
-- Undo: ALTER TABLE "CategoryModel" DROP COLUMN "filterGroup";
ALTER TABLE "CategoryModel" ADD COLUMN "filterGroup" TEXT;
