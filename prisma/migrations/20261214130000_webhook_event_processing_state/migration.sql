-- Add a PROCESSING state so the QStash worker can atomically claim a webhook
-- event (RECEIVED -> PROCESSING) and avoid double-processing under QStash's
-- at-least-once delivery. Additive; existing rows and states are unchanged.
ALTER TYPE "WebhookEventState" ADD VALUE IF NOT EXISTS 'PROCESSING' AFTER 'RECEIVED';
