-- CreateEnum
CREATE TYPE "CollectionPrefState" AS ENUM ('FAVORITE', 'MUTED');

-- CreateTable
CREATE TABLE "CollectionPref" (
    "userId" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "state" "CollectionPrefState" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CollectionPref_pkey" PRIMARY KEY ("userId","slug")
);

-- AddForeignKey
ALTER TABLE "CollectionPref" ADD CONSTRAINT "CollectionPref_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
