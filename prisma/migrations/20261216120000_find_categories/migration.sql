-- AlterTable
ALTER TABLE "QueueItem" ADD COLUMN     "alsoIn" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "Category" ADD COLUMN     "childAxis" TEXT;

-- CreateTable
CREATE TABLE "FindCategory" (
    "findId" TEXT NOT NULL,
    "categoryKey" TEXT NOT NULL,
    "origin" "Origin" NOT NULL DEFAULT 'HUMAN',
    "rule" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FindCategory_pkey" PRIMARY KEY ("findId","categoryKey")
);

-- CreateIndex
CREATE INDEX "FindCategory_categoryKey_idx" ON "FindCategory"("categoryKey");

-- AddForeignKey
ALTER TABLE "FindCategory" ADD CONSTRAINT "FindCategory_findId_fkey" FOREIGN KEY ("findId") REFERENCES "Find"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FindCategory" ADD CONSTRAINT "FindCategory_categoryKey_fkey" FOREIGN KEY ("categoryKey") REFERENCES "Category"("key") ON DELETE CASCADE ON UPDATE CASCADE;
