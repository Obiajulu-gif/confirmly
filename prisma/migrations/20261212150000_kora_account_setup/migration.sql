-- Kora split recipients are added by hand in Kora's dashboard; track that setup.
CREATE TYPE "KoraSetupStatus" AS ENUM ('WAITING', 'ADDED', 'READY', 'PROBLEM');

ALTER TABLE "MerchantPaymentProfile"
  ADD COLUMN "koraStatus" "KoraSetupStatus",
  ADD COLUMN "koraSplitRef" TEXT,
  ADD COLUMN "koraProblem" TEXT,
  ADD COLUMN "koraReadyAt" TIMESTAMP(3),
  ADD COLUMN "koraReadyBy" TEXT;
