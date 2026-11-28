-- CreateTable
CREATE TABLE "SourceHealth" (
    "source" "SourceSite" NOT NULL,
    "blocked" BOOLEAN NOT NULL DEFAULT false,
    "since" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "note" TEXT,

    CONSTRAINT "SourceHealth_pkey" PRIMARY KEY ("source")
);
