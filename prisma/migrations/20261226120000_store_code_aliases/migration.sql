-- Codes a store used before it was renamed. They keep working, so QR codes and
-- links customers already have still open the right store.
CREATE TABLE "StoreCodeAlias" (
    "code" TEXT NOT NULL,
    "merchantId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StoreCodeAlias_pkey" PRIMARY KEY ("code")
);

CREATE INDEX "StoreCodeAlias_merchantId_idx" ON "StoreCodeAlias"("merchantId");

ALTER TABLE "StoreCodeAlias" ADD CONSTRAINT "StoreCodeAlias_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
