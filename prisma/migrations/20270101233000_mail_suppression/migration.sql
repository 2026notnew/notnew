-- CreateEnum
CREATE TYPE "MailSuppressionReason" AS ENUM ('BOUNCE', 'COMPLAINT', 'MANUAL');

-- AlterTable
ALTER TABLE "Message" ADD COLUMN     "inboundId" TEXT;

-- CreateTable
CREATE TABLE "MailSuppression" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "reason" "MailSuppressionReason" NOT NULL,
    "detail" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MailSuppression_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MailSuppression_email_key" ON "MailSuppression"("email");

-- CreateIndex
CREATE UNIQUE INDEX "Message_inboundId_key" ON "Message"("inboundId");
