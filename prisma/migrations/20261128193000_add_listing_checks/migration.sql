-- AlterTable
ALTER TABLE "Find" ADD COLUMN     "previousUrls" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "relistedAt" TIMESTAMP(3),
ADD COLUMN     "sourceCheckedAt" TIMESTAMP(3),
ADD COLUMN     "sourceGoneAt" TIMESTAMP(3),
ADD COLUMN     "sourceGoneReason" TEXT;
