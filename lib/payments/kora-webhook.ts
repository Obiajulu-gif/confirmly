import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { logger } from "@/lib/logger";
import { webhookEventKey } from "@/lib/references";
import { processTransferEvent } from "@/lib/payments/kora-transfers";
import { verifyWithGateway } from "@/lib/payments/gateway";
import {
  applyVerifiedTransaction,
  sendPaidNotification,
} from "@/lib/payments/service";
import { AUDIT, recordAudit } from "@/lib/orders/audit";

/**
 * Kora webhook processing. Same rules as Monnify: the webhook body is only a
 * HINT. Payment state always comes from a direct server-to-server
 * `GET /charges/:reference` call.
 *
 * Events: charge.* (sales), transfer.* (payouts to merchants) and refund.*
 * (refunds to customers), each success or failed.
 */

const koraWebhookSchema = z.object({
  event: z.string(),
  data: z
    .object({
      reference: z.string().optional(),
      payment_reference: z.string().optional(),
      status: z.string().optional(),
      amount: z.union([z.number(), z.string()]).optional(),
      fee: z.union([z.number(), z.string()]).optional(),
      currency: z.string().optional(),
      payment_method: z.string().optional(),
    })
    .passthrough(),
});

export interface KoraWebhookOutcome {
  accepted: boolean;
  duplicate: boolean;
  eventKey: string | null;
}

/** Validates shape + stores the event exactly once. Fast path for the route. */
export async function registerKoraEvent(rawBody: string): Promise<KoraWebhookOutcome> {
  let parsedBody: unknown;
  try {
    parsedBody = JSON.parse(rawBody);
  } catch {
    return { accepted: false, duplicate: false, eventKey: null };
  }
  const parsed = koraWebhookSchema.safeParse(parsedBody);
  if (!parsed.success) {
    logger.warn("kora webhook: unrecognized payload shape");
    return { accepted: false, duplicate: false, eventKey: null };
  }
  const { event, data } = parsed.data;
  const reference = data.reference ?? data.payment_reference;
  if (!reference) {
    return { accepted: false, duplicate: false, eventKey: null };
  }
  const eventKey = webhookEventKey("kora", [event, reference]);

  try {
    await prisma.webhookEvent.create({
      data: {
        provider: "KORA",
        providerEventKey: eventKey,
        eventType: event,
        // Sanitised subset only — never the raw provider payload.
        payload: {
          event,
          reference: data.reference,
          paymentReference: data.payment_reference,
          status: data.status,
          amount: data.amount,
          fee: data.fee,
          currency: data.currency,
          paymentMethod: data.payment_method,
          // Kora doesn't document its split payout events. Keep the field NAMES
          // (never the values) so we can see what a real one contains.
          ...(event.startsWith("charge.") ? {} : { fields: Object.keys(data) }),
        },
        state: "RECEIVED",
      },
    });
  } catch (err) {
    if (isUniqueViolation(err)) {
      logger.info("duplicate kora webhook ignored", { eventKey });
      return { accepted: true, duplicate: true, eventKey };
    }
    throw err;
  }
  return { accepted: true, duplicate: false, eventKey };
}

/** Slow path: verify with Kora and apply. Runs after the 200 response. */
export async function processKoraEvent(eventKey: string): Promise<void> {
  const event = await prisma.webhookEvent.findUnique({
    where: { providerEventKey: eventKey },
  });
  if (!event || event.state === "PROCESSED") return;

  const payload = event.payload as { reference?: string; paymentReference?: string };

  try {
    if (!event.eventType.startsWith("charge.")) {
      const ours = await processTransferEvent(event.eventType, payload.reference);
      await markEvent(
        eventKey,
        ours ? "PROCESSED" : "IGNORED",
        ours ? undefined : "no matching payout or refund"
      );
      return;
    }

    const payment = await findPayment(payload);
    if (!payment) {
      await markEvent(eventKey, "IGNORED", "no matching payment");
      return;
    }

    await recordAudit({
      merchantId: payment.order.merchantId,
      orderId: payment.orderId,
      event: AUDIT.WEBHOOK_RECEIVED,
      actor: "PROVIDER",
      metadata: { eventType: event.eventType, provider: "KORA" },
    });

    // Authoritative verification — never trust the webhook body.
    const verified = await verifyWithGateway(payment);
    const result = await applyVerifiedTransaction(payment.id, verified);
    await sendPaidNotification(result);

    await markEvent(eventKey, "PROCESSED");
  } catch (err) {
    logger.error("kora webhook processing failed", {
      eventKey,
      reason: err instanceof Error ? err.message : "unknown",
    });
    await prisma.webhookEvent.update({
      where: { providerEventKey: eventKey },
      data: {
        state: "FAILED",
        attempts: { increment: 1 },
        errorSummary: err instanceof Error ? err.message.slice(0, 300) : "unknown",
      },
    });
  }
}

async function markEvent(
  eventKey: string,
  state: "PROCESSED" | "IGNORED",
  errorSummary?: string
) {
  await prisma.webhookEvent.update({
    where: { providerEventKey: eventKey },
    data: {
      state,
      attempts: { increment: 1 },
      processedAt: new Date(),
      errorSummary: errorSummary ?? null,
    },
  });
}

/** Kora echoes OUR reference (Payment.invoiceReference) on charge events. */
async function findPayment(payload: { reference?: string; paymentReference?: string }) {
  const candidates = [payload.reference, payload.paymentReference].filter(
    (v): v is string => Boolean(v)
  );
  for (const reference of candidates) {
    const byInvoice = await prisma.payment.findUnique({
      where: { invoiceReference: reference },
      include: { order: true },
    });
    if (byInvoice) return byInvoice;
    const byPaymentRef = await prisma.payment.findUnique({
      where: { paymentReference: reference },
      include: { order: true },
    });
    if (byPaymentRef) return byPaymentRef;
  }
  return null;
}

function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code?: string }).code === "P2002"
  );
}
