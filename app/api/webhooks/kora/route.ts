import { NextRequest, NextResponse } from "next/server";
import { defer } from "@/lib/defer";
import { requireEnv } from "@/lib/env";
import { logger } from "@/lib/logger";
import { verifyKoraSignature } from "@/lib/kora/signature";
import { processKoraEvent, registerKoraEvent } from "@/lib/payments/kora-webhook";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Kora webhook. Raw body first, `x-korapay-signature` validation (HMAC-SHA256
 * of the `data` object), unique event insert, fast 200, then
 * server-to-server verification before any state change. Kora retries any
 * non-200 for up to 72 hours, so signed-but-unusable events still get 200.
 */
export async function POST(request: NextRequest) {
  const rawBody = await request.text();
  const signature = request.headers.get("x-korapay-signature");

  let secretKey: string;
  try {
    secretKey = requireEnv("KORA_SECRET_KEY").KORA_SECRET_KEY;
  } catch {
    logger.error("kora webhook hit but KORA_SECRET_KEY is not configured");
    return new NextResponse("Not configured", { status: 503 });
  }

  if (!verifyKoraSignature(rawBody, signature, secretKey)) {
    logger.warn("kora webhook rejected: invalid signature");
    return new NextResponse("Invalid signature", { status: 401 });
  }

  const outcome = await registerKoraEvent(rawBody);
  if (!outcome.accepted) {
    return NextResponse.json({ received: true, note: "unrecognized payload" });
  }
  if (outcome.duplicate) {
    return NextResponse.json({ received: true, duplicate: true });
  }

  const eventKey = outcome.eventKey;
  if (eventKey) {
    defer(() => processKoraEvent(eventKey));
  }
  return NextResponse.json({ received: true });
}
