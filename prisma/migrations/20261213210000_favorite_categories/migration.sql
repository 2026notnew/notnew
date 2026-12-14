-- CreateTable
CREATE TABLE "FavoriteCategory" (
    "userId" TEXT NOT NULL,
    "categoryKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FavoriteCategory_pkey" PRIMARY KEY ("userId","categoryKey")
);

-- CreateIndex
CREATE INDEX "FavoriteCategory_categoryKey_idx" ON "FavoriteCategory"("categoryKey");

-- AddForeignKey
ALTER TABLE "FavoriteCategory" ADD CONSTRAINT "FavoriteCategory_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FavoriteCategory" ADD CONSTRAINT "FavoriteCategory_categoryKey_fkey" FOREIGN KEY ("categoryKey") REFERENCES "Category"("key") ON DELETE CASCADE ON UPDATE CASCADE;

