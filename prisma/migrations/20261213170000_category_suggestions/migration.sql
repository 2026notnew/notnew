-- CreateEnum
CREATE TYPE "SuggestionStatus" AS ENUM ('OPEN', 'CREATED', 'DISMISSED');

-- CreateTable
CREATE TABLE "Subcategory" (
    "id" TEXT NOT NULL,
    "category" "Category" NOT NULL,
    "slug" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "theme" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdByName" TEXT NOT NULL,

    CONSTRAINT "Subcategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CategorySuggestion" (
    "id" TEXT NOT NULL,
    "category" "Category" NOT NULL,
    "theme" TEXT NOT NULL,
    "count" INTEGER NOT NULL,
    "examples" TEXT[],
    "status" "SuggestionStatus" NOT NULL DEFAULT 'OPEN',
    "computedAt" TIMESTAMP(3) NOT NULL,
    "decidedAt" TIMESTAMP(3),
    "decidedByName" TEXT,

    CONSTRAINT "CategorySuggestion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Subcategory_category_slug_key" ON "Subcategory"("category", "slug");

-- CreateIndex
CREATE UNIQUE INDEX "Subcategory_category_theme_key" ON "Subcategory"("category", "theme");

-- CreateIndex
CREATE INDEX "CategorySuggestion_status_idx" ON "CategorySuggestion"("status");

-- CreateIndex
CREATE UNIQUE INDEX "CategorySuggestion_category_theme_key" ON "CategorySuggestion"("category", "theme");

