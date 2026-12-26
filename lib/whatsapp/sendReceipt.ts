import "server-only";
import { prisma } from "@/lib/db";
import { isDemoMode } from "@/lib/env";
import { logger } from "@/lib/logger";
import { randomCode } from "@/lib/references";
import { formatCurrency } from "@/lib/receipts/formatReceiptData";
import { issueAndGenerateReceipt, receiptUrl } from "@/lib/receipts";
import { sendText, sendImageByUrl } from "@/lib/whatsapp/client";
import { withCustomerSender } from "@/lib/whatsapp/credentials";
import { normalizeWhatsAppNumber } from "@/lib/orders/onboarding";

export interface SendReceiptInput {
  orderId: string;
  recipientPhone?: string;
  forceRegenerate?: boolean;
}

export interface SendReceiptResult {
  success: boolean;
  providerMessageId?: string;
  receiptId: string;
  imageUrl?: string | null;
  error?: string;
}

/**
 * Builds the concise WhatsApp message text matching PRD Section 25.
 */
export function buildReceiptWhatsAppMessage(input: {
  customerName: string;
  storeName: string;
  reference: string;
  amountKobo: number;
  currency?: string;
}): string {
  const firstName = input.customerName.trim().split(/\s+/)[0] || "there";
  const formattedAmount = formatCurrency(input.amountKobo, input.currency || "NGN");

  return [
    `Hi ${firstName}, here's your receipt from ${input.storeName}.`,
    "",
    `Order: ${input.reference}`,
    `Amount: ${formattedAmount}`,
  ].join("\n");
}

/**
 * Delivers the branded digital receipt via WhatsApp API.
 * PRD Section 24, 25, 26:
 * - Isolated from receipt generator
 * - Concise text notification + branded receipt PNG image
 * - Failure is handled gracefully and independently of transaction success
 */
export async function sendReceiptViaWhatsApp(
  input: SendReceiptInput
): Promise<SendReceiptResult> {
  const order = await prisma.order.findUnique({
    where: { id: input.orderId },
    include: {
      customer: true,
      merchant: true,
      receipt: true,
    },
  });

  if (!order) {
    return { success: false, receiptId: "", error: "ORDER_NOT_FOUND" };
  }

  // 1. Ensure receipt is generated and stored
  let receipt = order.receipt;
  try {
    const res = await issueAndGenerateReceipt(order.id);
    receipt = res.receipt;
  } catch (receiptGenError) {
    logger.error("failed to generate receipt image during WhatsApp send, ensuring receipt record", {
      orderId: order.id,
      error: receiptGenError instanceof Error ? receiptGenError.message : "unknown",
    });
    if (!receipt) {
      const { issueReceipt } = await import("@/lib/receipts");
      const res = await issueReceipt(order.id);
      receipt = res.receipt;
    }
  }

  if (!receipt) {
    return { success: false, receiptId: "", error: "RECEIPT_ISSUANCE_FAILED" };
  }

  // 2. Determine destination phone number
  const candidatePhone =
    input.recipientPhone ||
    (order.customer.phoneNumber && /\d{10,15}/.test(order.customer.phoneNumber) ? order.customer.phoneNumber : null) ||
    order.customer.waId ||
    order.customer.phoneNumber ||
    "";
  const normalized = normalizeWhatsAppNumber(candidatePhone);
  const to = normalized || candidatePhone.replace(/\D/g, "");
  if (!to || to.length < 10) {
    logger.warn("cannot send WhatsApp receipt: missing customer phone number", {
      orderId: order.id,
      candidatePhone,
    });
    return {
      success: false,
      receiptId: receipt.id,
      imageUrl: receipt.imageUrl,
      error: "INVALID_PHONE_NUMBER",
    };
  }

  const messageText = buildReceiptWhatsAppMessage({
    customerName: order.customer.name || "Customer",
    storeName: order.merchant.name,
    reference: order.reference,
    amountKobo: order.totalKobo,
    currency: order.merchant.currency,
  });

  const fromCustomersChat = <T>(send: () => Promise<T>) =>
    withCustomerSender(order.merchantId, order.customer.waId, send);

  let providerMessageId: string;

  try {
    if (isDemoMode()) {
      providerMessageId = `demo-${randomCode(12)}`;
      logger.info("demo mode: WhatsApp receipt marked sent", {
        orderId: order.id,
        receiptId: receipt.id,
      });
    } else {
      // If imageUrl is public HTTPS, send image with caption
      const isPublicHttps = receipt.imageUrl && /^https:\/\//i.test(receipt.imageUrl);

      if (isPublicHttps) {
        try {
          const sendResult = await fromCustomersChat(() =>
            sendImageByUrl(to, { imageUrl: receipt.imageUrl!, caption: messageText })
          );
          providerMessageId = sendResult.providerMessageId;
        } catch (imageErr) {
          logger.warn("WhatsApp image delivery failed, falling back to text with receipt link", {
            orderId: order.id,
            error: imageErr instanceof Error ? imageErr.message : "unknown",
          });
          const textWithLink = `${messageText}\n\nView receipt: ${receiptUrl(receipt.token)}`;
          const fallbackResult = await fromCustomersChat(() => sendText(to, textWithLink));
          providerMessageId = fallbackResult.providerMessageId;
        }
      } else {
        // Fallback for non-public HTTPS (e.g. dev/staging): send message text with receipt link
        const textWithLink = `${messageText}\n\nView receipt: ${receiptUrl(receipt.token)}`;
        const sendResult = await fromCustomersChat(() => sendText(to, textWithLink));
        providerMessageId = sendResult.providerMessageId;
      }
    }

    // Recorded like any other message, so a later "failed" from Meta shows up
    // in the chat instead of disappearing.
    await prisma.whatsAppMessage
      .create({
        data: {
          providerMessageId,
          merchantId: order.merchantId,
          customerId: order.customerId,
          conversationId: order.conversationId,
          direction: "OUTBOUND",
          type: receipt.imageUrl ? "IMAGE" : "TEXT",
          textBody: messageText,
          status: isDemoMode() ? "SENT" : "QUEUED",
        },
      })
      .catch(() => undefined);

    // Update receipt status
    await prisma.receipt.update({
      where: { id: receipt.id },
      data: {
        status: "SENT",
        sentAt: new Date(),
      },
    });

    return {
      success: true,
      providerMessageId,
      receiptId: receipt.id,
      imageUrl: receipt.imageUrl,
    };
  } catch (err) {
    logger.error("failed to deliver WhatsApp receipt", {
      orderId: order.id,
      receiptId: receipt.id,
      error: err instanceof Error ? err.message : "unknown",
    });

    return {
      success: false,
      receiptId: receipt.id,
      imageUrl: receipt.imageUrl,
      error: err instanceof Error ? err.message : "WHATSAPP_DELIVERY_ERROR",
    };
  }
}
