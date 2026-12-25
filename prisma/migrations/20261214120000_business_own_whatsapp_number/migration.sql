-- Per-business own WhatsApp number (Tech Provider / Embedded Signup). All
-- columns are nullable and additive: a business with these unset stays on the
-- shared Confirmly number + store code, so existing ordering is unchanged.

-- AlterTable
ALTER TABLE "Business" ADD COLUMN "wabaId" TEXT,
ADD COLUMN "waPhoneNumberId" TEXT,
ADD COLUMN "waDisplayNumber" TEXT,
ADD COLUMN "waAccessTokenEnc" TEXT,
ADD COLUMN "waStatus" TEXT NOT NULL DEFAULT 'none',
ADD COLUMN "waConnectedAt" TIMESTAMP(3),
ADD COLUMN "waNumberProvider" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Business_wabaId_key" ON "Business"("wabaId");

-- CreateIndex
CREATE UNIQUE INDEX "Business_waPhoneNumberId_key" ON "Business"("waPhoneNumberId");
