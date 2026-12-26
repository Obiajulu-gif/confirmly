-- AlterTable
ALTER TABLE "Business" ADD COLUMN "waWelcomeMessage" TEXT;

-- AlterTable
ALTER TABLE "Customer" ADD COLUMN "waPhoneNumberId" TEXT;

-- CreateTable
CREATE TABLE "WhatsAppNumberFlow" (
    "phoneNumberId" TEXT NOT NULL,
    "flowId" TEXT,
    "version" TEXT NOT NULL,
    "published" BOOLEAN NOT NULL DEFAULT false,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WhatsAppNumberFlow_pkey" PRIMARY KEY ("phoneNumberId")
);

-- Customers who already wrote to a store after it connected its own number.
UPDATE "Customer" c
SET "waPhoneNumberId" = b."waPhoneNumberId"
FROM "Merchant" m
JOIN "Business" b ON b."id" = m."businessId"
WHERE c."merchantId" = m."id"
  AND b."waStatus" = 'connected'
  AND b."waPhoneNumberId" IS NOT NULL
  AND b."waConnectedAt" IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM "WhatsAppMessage" w
    WHERE w."customerId" = c."id"
      AND w."direction" = 'INBOUND'
      AND w."createdAt" >= b."waConnectedAt"
  );
