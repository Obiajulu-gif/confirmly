import "server-only";
import { randomInt } from "crypto";
import { prisma } from "@/lib/db";
import { env, requireEnv } from "@/lib/env";
import { encryptString } from "@/lib/crypto";
import { logger } from "@/lib/logger";
import { defer } from "@/lib/defer";
import { ensureBusinessFlow } from "@/lib/whatsapp/number-flow";

/**
 * WhatsApp Embedded Signup — server side.
 *
 * After the merchant completes Meta's Embedded Signup popup, the browser hands
 * us an auth `code`, the chosen `phoneNumberId` and `wabaId`. We then:
 *   1. exchange the code for a business access token,
 *   2. register the number for Cloud API with a fresh two-step PIN,
 *   3. subscribe this app to the WABA's webhooks,
 *   4. save the encrypted token + ids on the Business.
 *
 * From then on the inbound webhook resolves the business by phone_number_id and
 * binds its sender (see credentials.ts / context.ts).
 *
 * Gated on Meta App Review advanced access. `embeddedSignupConfigured()` is
 * false until WHATSAPP_APP_ID + WHATSAPP_APP_SECRET are set, so the route and
 * UI degrade cleanly before then.
 */

export class EmbeddedSignupError extends Error {
  constructor(
    message: string,
    public readonly step: string,
    public readonly status: number = 502
  ) {
    super(message);
    this.name = "EmbeddedSignupError";
  }
}

export function embeddedSignupConfigured(): boolean {
  const e = env();
  return Boolean(e.WHATSAPP_APP_ID && e.WHATSAPP_APP_SECRET);
}

function graph(path: string): string {
  return `https://graph.facebook.com/${env().WHATSAPP_GRAPH_VERSION}/${path}`;
}

async function graphJson(
  url: string,
  init: RequestInit,
  step: string
): Promise<Record<string, unknown>> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(15_000) });
  } catch (err) {
    throw new EmbeddedSignupError(
      `network error: ${err instanceof Error ? err.message : "unknown"}`,
      step
    );
  }
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const error = (data.error ?? {}) as { message?: string };
    throw new EmbeddedSignupError(
      error.message ?? `HTTP ${res.status} at ${step}`,
      step,
      res.status >= 400 && res.status < 500 ? 400 : 502
    );
  }
  return data;
}

/** Exchange the Embedded Signup code for a business access token. */
async function exchangeCodeForToken(code: string): Promise<string> {
  const e = requireEnv("WHATSAPP_APP_ID", "WHATSAPP_APP_SECRET");
  const url = new URL(graph("oauth/access_token"));
  url.searchParams.set("client_id", e.WHATSAPP_APP_ID);
  url.searchParams.set("client_secret", e.WHATSAPP_APP_SECRET);
  url.searchParams.set("code", code);
  const data = await graphJson(url.toString(), { method: "GET" }, "token_exchange");
  const token = data.access_token;
  if (typeof token !== "string" || !token) {
    throw new EmbeddedSignupError("no access_token in response", "token_exchange");
  }
  return token;
}

/** Register the number for Cloud API with a fresh two-step PIN. */
async function registerNumber(
  phoneNumberId: string,
  token: string,
  pin: string
): Promise<void> {
  await graphJson(
    graph(`${phoneNumberId}/register`),
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ messaging_product: "whatsapp", pin }),
    },
    "register"
  );
}

/** Subscribe this app to the WABA so its webhooks reach us. */
async function subscribeApp(wabaId: string, token: string): Promise<void> {
  await graphJson(
    graph(`${wabaId}/subscribed_apps`),
    { method: "POST", headers: { Authorization: `Bearer ${token}` } },
    "subscribe"
  );
}

/** Reads the human-readable display number (for wa.me links). Best-effort. */
async function fetchDisplayNumber(
  phoneNumberId: string,
  token: string
): Promise<string | null> {
  try {
    const data = await graphJson(
      graph(`${phoneNumberId}?fields=display_phone_number`),
      { method: "GET", headers: { Authorization: `Bearer ${token}` } },
      "display_number"
    );
    const n = data.display_phone_number;
    return typeof n === "string" ? n : null;
  } catch {
    return null;
  }
}

export interface ConnectInput {
  code: string;
  phoneNumberId: string;
  wabaId: string;
  /** Provider name when Confirmly provisioned the number for them. */
  numberProvider?: string;
}

export interface ConnectResult {
  status: "connected";
  displayNumber: string | null;
}

/**
 * Completes the connection for a business. Idempotent-ish: re-running with the
 * same number overwrites the stored token. The two-step PIN is generated here
 * and not persisted — Meta lets the owner reset it later from WhatsApp Manager.
 */
export async function connectBusinessNumber(
  businessId: string,
  input: ConnectInput
): Promise<ConnectResult> {
  if (!embeddedSignupConfigured()) {
    throw new EmbeddedSignupError(
      "Embedded Signup is not configured",
      "config",
      503
    );
  }

  // Guard: don't let two businesses claim the same number.
  const clash = await prisma.business.findFirst({
    where: { waPhoneNumberId: input.phoneNumberId, id: { not: businessId } },
    select: { id: true },
  });
  if (clash) {
    throw new EmbeddedSignupError(
      "This WhatsApp number is already connected to another business",
      "claim",
      409
    );
  }

  await prisma.business.update({
    where: { id: businessId },
    data: { waStatus: "connecting" },
  });

  const token = await exchangeCodeForToken(input.code);
  const pin = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await registerNumber(input.phoneNumberId, token, pin);
  await subscribeApp(input.wabaId, token);
  const displayNumber = await fetchDisplayNumber(input.phoneNumberId, token);

  await prisma.business.update({
    where: { id: businessId },
    data: {
      wabaId: input.wabaId,
      waPhoneNumberId: input.phoneNumberId,
      waDisplayNumber: displayNumber,
      waAccessTokenEnc: encryptString(token),
      waStatus: "connected",
      waConnectedAt: new Date(),
      waNumberProvider: input.numberProvider ?? null,
    },
  });

  logger.info("business WhatsApp number connected", {
    businessId,
    phoneNumberId: input.phoneNumberId,
  });

  // Give the number the same order form the shared number has.
  defer(() => ensureBusinessFlow(input.phoneNumberId).then(() => undefined));

  return { status: "connected", displayNumber };
}
