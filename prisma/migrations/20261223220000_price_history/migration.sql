-- AlterTable
ALTER TABLE "Find" ADD COLUMN "priceDroppedAt" TIMESTAMP(3),
ADD COLUMN "priceWas" DOUBLE PRECISION;

-- CreateTable
CREATE TABLE "FindPrice" (
    "id" TEXT NOT NULL,
    "findId" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "currency" TEXT NOT NULL,
    "seenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FindPrice_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FindPrice_findId_seenAt_idx" ON "FindPrice"("findId", "seenAt");

-- AddForeignKey
ALTER TABLE "FindPrice" ADD CONSTRAINT "FindPrice_findId_fkey" FOREIGN KEY ("findId") REFERENCES "Find"("id") ON DELETE CASCADE ON UPDATE CASCADE;
