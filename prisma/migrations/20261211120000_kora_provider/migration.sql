-- Kora (Korapay) as a second payment provider.
ALTER TYPE "PaymentProvider" ADD VALUE IF NOT EXISTS 'KORA';
ALTER TYPE "WebhookProvider" ADD VALUE IF NOT EXISTS 'KORA';
