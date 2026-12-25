import { NextRequest, NextResponse } from "next/server";
import { Receiver } from "@upstash/qstash";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { webhookEventKey } from "@/lib/references";
import { parseWebhookPayload, waWebhookSchema } from "@/lib/whatsapp/types";
import { resolveWaCredsByPhoneNumberId } from "@/lib/whatsapp/credentials";
import { runWebhookProcessing } from "@/lib/whatsapp/process-event";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * QStash worker: processes an inbound WhatsApp webhook payload that the main
 * webhook enqueued. QStash's signature proves the body came from our own
 * publish (Meta's signature was already verified at the webhook), so we don't
 * re-check Meta here.
 *
 * Idempotent against QStash's at-least-once delivery: each message is claimed
 * by flipping its WebhookEvent RECEIVED -> PROCESSING in one atomic update;
 * only the invocation that wins the claim processes it.
 */
export async function POST(request: NextRequest) {
  const rawBody = await request.text();
  const signature = request.headers.get("upstash-signature");

  const e = env();
  if (!e.QSTASH_CURRENT_SIGNING_KEY || !e.QSTASH_NEXT_SIGNING_KEY) {
    logger.error("qstash worker hit but signing keys are not configured");
    return new NextResponse("Not configured", { status: 503 });
  }
  const receiver = new Receiver({
    currentSigningKey: e.QSTASH_CURRENT_SIGNING_KEY,
    nextSigningKey: e.QSTASH_NEXT_SIGNING_KEY,
  });
  try {
    const valid = await receiver.verify({ signature: signature ?? "", body: rawBody });
    if (!valid) throw new Error("invalid");
  } catch {
    logger.warn("qstash worker rejected: invalid signature");
    return new NextResponse("Invalid signature", { status: 401 });
  }

  const parsed = waWebhookSchema.safeParse(JSON.parse(rawBody));
  if (!parsed.success) return NextResponse.json({ received: true });
  const webhook = parseWebhookPayload(parsed.data);

  const bizCreds = await resolveWaCredsByPhoneNumberId(webhook.phoneNumberId);

  // Claim each message atomically (RECEIVED -> PROCESSING); process only wins.
  const claimed = new Set<string>();
  for (const message of webhook.messages) {
    const key = webhookEventKey("wa", ["msg", message.providerMessageId]);
    const res = await prisma.webhookEvent.updateMany({
      where: { providerEventKey: key, state: "RECEIVED" },
      data: { state: "PROCESSING" },
    });
    if (res.count === 1) claimed.add(message.providerMessageId);
  }

  await runWebhookProcessing(webhook, bizCreds, (id) => claimed.has(id));

  return NextResponse.json({ received: true });
}
