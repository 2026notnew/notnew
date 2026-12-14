ALTER TABLE "Find" ADD COLUMN "model" TEXT;
ALTER TABLE "QueueItem" ADD COLUMN "model" TEXT;
CREATE INDEX "Find_category_model_idx" ON "Find"("category", "model");

CREATE TABLE "CategoryModel" (
    "categoryKey" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "keywords" TEXT[],
    "position" INTEGER NOT NULL DEFAULT 0,
    "source" TEXT NOT NULL DEFAULT 'staff',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CategoryModel_pkey" PRIMARY KEY ("categoryKey","slug")
);
