-- CreateTable
CREATE TABLE "CategoryRedirect" (
    "fromSlug" TEXT NOT NULL,
    "fromKey" TEXT NOT NULL,
    "toKey" TEXT NOT NULL,
    "batch" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CategoryRedirect_pkey" PRIMARY KEY ("fromSlug")
);

-- CreateTable
CREATE TABLE "FindMove" (
    "id" TEXT NOT NULL,
    "findId" TEXT NOT NULL,
    "fromKey" TEXT NOT NULL,
    "toKey" TEXT NOT NULL,
    "alsoIn" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "rule" TEXT NOT NULL,
    "batch" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FindMove_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CategoryRedirect_toKey_idx" ON "CategoryRedirect"("toKey");

-- CreateIndex
CREATE INDEX "FindMove_batch_idx" ON "FindMove"("batch");

-- CreateIndex
CREATE INDEX "FindMove_findId_idx" ON "FindMove"("findId");

-- AddForeignKey
ALTER TABLE "CategoryRedirect" ADD CONSTRAINT "CategoryRedirect_toKey_fkey" FOREIGN KEY ("toKey") REFERENCES "Category"("key") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FindMove" ADD CONSTRAINT "FindMove_findId_fkey" FOREIGN KEY ("findId") REFERENCES "Find"("id") ON DELETE CASCADE ON UPDATE CASCADE;
