-- A find has a photo when any of its images or source images is an http(s)
-- URL (same rule as src/lib/photos.ts). Kept by trigger on every write so no
-- code path can forget it; public pages filter on it.
ALTER TABLE "Find" ADD COLUMN "hasPhoto" BOOLEAN NOT NULL DEFAULT false;

CREATE FUNCTION find_has_photo() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW."hasPhoto" := EXISTS (
    SELECT 1 FROM unnest(NEW."images" || NEW."sourceImages") AS u WHERE u ~* '^https?://\S+$'
  );
  RETURN NEW;
END $$;

CREATE TRIGGER find_has_photo BEFORE INSERT OR UPDATE OF "images", "sourceImages", "hasPhoto" ON "Find"
  FOR EACH ROW EXECUTE FUNCTION find_has_photo();

UPDATE "Find" SET "images" = "images";

CREATE INDEX "Find_status_hasPhoto_createdAt_idx" ON "Find"("status", "hasPhoto", "createdAt");
