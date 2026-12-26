import "server-only";
import { prisma } from "@/lib/db";
import { logger } from "@/lib/logger";
import { webhookEventKey } from "@/lib/references";
import { parseWebhookPayload } from "@/lib/whatsapp/types";
import { preprocessCommerceMessage } from "@/lib/whatsapp/commerce-menu";
import { processInboundMessage } from "@/lib/orders/engine";
import { sendTypingIndicator } from "@/lib/whatsapp/client";
import { runWithWaCreds, type WaCreds } from "@/lib/whatsapp/context";
import { rememberCustomerNumber } from "@/lib/whatsapp/credentials";

type ParsedWebhook = ReturnType<typeof parseWebhookPayload>;

/**
 * Processes a parsed WhatsApp webhook: handle inbound messages and apply
 * delivery-status updates. Shared by the inline (defer) path and the queued
 * (QStash worker) path so both behave identically.
 *
 * `shouldProcess` decides which messages to handle — the inline caller passes
 * the ids it just inserted; the worker passes the ids whose WebhookEvent is
 * still unprocessed. Replies go out on `bizCreds` (the owning business's
 * number) or, when null, the shared Confirmly number via env.
 */
export async function runWebhookProcessing(
  webhook: ParsedWebhook,
  bizCreds: WaCreds | null,
  shouldProcess: (providerMessageId: string) => boolean
): Promise<void> {
  await runWithWaCreds(bizCreds, async () => {
    for (const message of webhook.messages) {
      if (!shouldProcess(message.providerMessageId)) continue;
      const key = webhookEventKey("wa", ["msg", message.providerMessageId]);
      try {
        // Show a "typing…" indicator so the chat feels alive before we reply.
        await sendTypingIndicator(message.providerMessageId).catch(() => {});
        const menuResult = await preprocessCommerceMessage(message);
        if (!menuResult.handled) {
          await processInboundMessage(menuResult.forwardedMessage ?? message);
        }
        await prisma.webhookEvent.updateMany({
          where: { providerEventKey: key },
          data: {
            state: "PROCESSED",
            processedAt: new Date(),
            attempts: { increment: 1 },
          },
        });
      } catch (err) {
        logger.error("inbound processing failed", {
          providerMessageId: message.providerMessageId,
          reason: err instanceof Error ? err.message : "unknown",
        });
        await prisma.webhookEvent.updateMany({
          where: { providerEventKey: key },
          data: {
            state: "FAILED",
            attempts: { increment: 1 },
            errorSummary:
              err instanceof Error ? err.message.slice(0, 300) : "unknown",
          },
        });
      }
      // Afterwards, because the message itself may have created the customer.
      await rememberCustomerNumber(message.from);
    }

    for (const status of webhook.statuses) {
      try {
        await prisma.whatsAppMessage.updateMany({
          where: { providerMessageId: status.providerMessageId },
          data: {
            status:
              status.status === "sent"
                ? "SENT"
                : status.status === "delivered"
                  ? "DELIVERED"
                  : status.status === "read"
                    ? "READ"
                    : status.status === "failed"
                      ? "FAILED"
                      : "QUEUED",
            // Persist Meta's reason so the merchant sees WHY a reply failed
            // (most often: the 24-hour customer-service window has closed).
            ...(status.status === "failed"
              ? {
                  payload: {
                    error:
                      status.error ??
                      "WhatsApp could not deliver this message",
                  },
                }
              : {}),
          },
        });
      } catch (err) {
        logger.warn("status update failed", {
          reason: err instanceof Error ? err.message : "unknown",
        });
      }
    }
  });
}
