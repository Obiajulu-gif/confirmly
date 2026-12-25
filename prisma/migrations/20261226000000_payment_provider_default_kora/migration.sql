-- Kora is the only provider for new payments. Old rows keep theirs.
ALTER TABLE "Payment" ALTER COLUMN "provider" SET DEFAULT 'KORA';
