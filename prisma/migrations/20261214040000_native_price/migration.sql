ALTER TABLE "Find" ADD COLUMN "priceAmount" DOUBLE PRECISION, ADD COLUMN "priceCurrency" TEXT;
ALTER TABLE "QueueItem" ADD COLUMN "priceAmount" DOUBLE PRECISION, ADD COLUMN "priceCurrency" TEXT;
ALTER TABLE "Find" ADD CONSTRAINT "Find_priceCurrency_iso" CHECK ("priceCurrency" ~ '^[A-Z]{3}$');
ALTER TABLE "QueueItem" ADD CONSTRAINT "QueueItem_priceCurrency_iso" CHECK ("priceCurrency" ~ '^[A-Z]{3}$');

CREATE TABLE "FxRate" (
    "currency" TEXT NOT NULL,
    "usdPer" DOUBLE PRECISION NOT NULL,
    "asOf" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "FxRate_pkey" PRIMARY KEY ("currency")
);
