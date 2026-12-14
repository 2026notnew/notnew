CREATE TABLE "Theme" (
    "theme" TEXT NOT NULL,
    "keywords" TEXT[],
    "source" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Theme_pkey" PRIMARY KEY ("theme")
);
