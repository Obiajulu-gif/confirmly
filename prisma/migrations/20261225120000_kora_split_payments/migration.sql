-- Kora split payments: what each checkout charged and where it was sent.
ALTER TABLE "Payment"
  ADD COLUMN "platformFeeKobo" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "koraSplitRef" TEXT;

-- Payouts to merchants through Kora.
ALTER TABLE "Withdrawal"
  ADD COLUMN "payoutProfileId" TEXT,
  ADD COLUMN "feeKobo" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "provider" "PaymentProvider",
  ADD COLUMN "providerFeeKobo" INTEGER,
  ADD COLUMN "sentAt" TIMESTAMP(3),
  ADD COLUMN "sentBy" TEXT;

-- Refunds to customers.
CREATE TYPE "RefundStatus" AS ENUM ('PROCESSING', 'COMPLETED', 'FAILED');

CREATE TABLE "Refund" (
  "id" TEXT NOT NULL,
  "reference" TEXT NOT NULL,
  "paymentId" TEXT NOT NULL,
  "amountKobo" INTEGER NOT NULL,
  "merchantDebitKobo" INTEGER NOT NULL DEFAULT 0,
  "reason" TEXT NOT NULL,
  "status" "RefundStatus" NOT NULL DEFAULT 'PROCESSING',
  "failureReason" TEXT,
  "requestedBy" TEXT NOT NULL,
  "completedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Refund_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Refund_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "Refund_reference_key" ON "Refund"("reference");
CREATE INDEX "Refund_paymentId_idx" ON "Refund"("paymentId");
CREATE INDEX "Refund_status_idx" ON "Refund"("status");

-- One ledger entry of each kind per withdrawal and per refund.
ALTER TABLE "WalletLedgerEntry" ADD COLUMN "refundId" TEXT;
CREATE UNIQUE INDEX "WalletLedgerEntry_type_withdrawalId_key" ON "WalletLedgerEntry"("type", "withdrawalId");
CREATE UNIQUE INDEX "WalletLedgerEntry_type_refundId_key" ON "WalletLedgerEntry"("type", "refundId");
