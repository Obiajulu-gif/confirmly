import "server-only";
import { createHash, createPublicKey } from "node:crypto";
import flowJson from "@/flows/order-flow.json";
import { prisma } from "@/lib/db";
import { appUrl, env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { currentWaCreds } from "@/lib/whatsapp/context";
import { resolveWaCredsByPhoneNumberId } from "@/lib/whatsapp/credentials";

/**
 * Installs the order form on a WhatsApp number.
 *
 * Meta ties a form to one WhatsApp Business account and an encryption key to
 * one number, so the shared number's form cannot be sent from a merchant's own
 * number. Each number therefore gets its own published copy of
 * flows/order-flow.json, installed when the number connects, on its first
 * chat, or by the daily job. Published forms can't be edited: when the JSON
 * changes, the version changes and a new copy is published.
 */

const FLOW_JSON = JSON.stringify(flowJson);
export const FLOW_VERSION = createHash("sha256").update(FLOW_JSON).digest("hex").slice(0, 12);

/** After a failure, leave Meta alone this long before trying again. */
const RETRY_AFTER_MS = 60 * 60_000;

interface Sender {
  phoneNumberId: string;
  accessToken: string;
  wabaId: string;
}

async function graph(
  path: string,
  token: string,
  body: Record<string, string | boolean | string[]>
): Promise<Record<string, unknown>> {
  const res = await fetch(`https://graph.facebook.com/${env().WHATSAPP_GRAPH_VERSION}/${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const error = (data.error ?? {}) as {
      message?: string;
      error_user_msg?: string;
      code?: number;
    };
    throw new Error(
      `${path.split("/").pop()}: ${error.error_user_msg ?? error.message ?? `HTTP ${res.status}`}${error.code ? ` (code ${error.code})` : ""}`
    );
  }
  return data;
}

/** The public half of the key the form endpoint decrypts with. */
export function flowPublicKeyPem(privateKeyPem: string, passphrase?: string): string {
  return createPublicKey({ key: privateKeyPem, ...(passphrase ? { passphrase } : {}) })
    .export({ type: "spki", format: "pem" })
    .toString();
}

/** Installs (or upgrades) the form on a number. Returns its id, or null. */
export async function ensureNumberFlow(sender: Sender): Promise<string | null> {
  const { phoneNumberId, accessToken, wabaId } = sender;
  const row = await prisma.whatsAppNumberFlow.findUnique({ where: { phoneNumberId } });
  if (row?.published && row.version === FLOW_VERSION) return row.flowId;
  if (
    row?.error &&
    row.version === FLOW_VERSION &&
    Date.now() - row.updatedAt.getTime() < RETRY_AFTER_MS
  ) {
    return null;
  }

  const e = env();
  if (!e.WHATSAPP_FLOW_PRIVATE_KEY || !appUrl().startsWith("https://")) return null;

  // A draft left by an earlier failed try of this same version is reused,
  // because Meta refuses two forms with one name.
  let flowId = row && !row.published && row.version === FLOW_VERSION ? row.flowId : null;
  const save = (data: { published: boolean; error: string | null }) =>
    prisma.whatsAppNumberFlow.upsert({
      where: { phoneNumberId },
      create: { phoneNumberId, version: FLOW_VERSION, flowId, ...data },
      update: { version: FLOW_VERSION, flowId, ...data },
    });

  try {
    await graph(`${phoneNumberId}/whatsapp_business_encryption`, accessToken, {
      business_public_key: flowPublicKeyPem(
        e.WHATSAPP_FLOW_PRIVATE_KEY,
        e.WHATSAPP_FLOW_PRIVATE_KEY_PASSPHRASE
      ),
    });
    if (!flowId) {
      const created = await graph(`${wabaId}/flows`, accessToken, {
        name: `Order form ${FLOW_VERSION} ${Date.now().toString(36)}`,
        categories: ["OTHER"],
        flow_json: FLOW_JSON,
        endpoint_uri: `${appUrl().replace(/\/$/, "")}/api/whatsapp/flow`,
      });
      if (typeof created.id !== "string") throw new Error("flows: no id in response");
      flowId = created.id;
      const problems = created.validation_errors;
      if (Array.isArray(problems) && problems.length) {
        throw new Error(`flows: ${JSON.stringify(problems).slice(0, 300)}`);
      }
    }
    await graph(`${flowId}/publish`, accessToken, {});
    await save({ published: true, error: null });
    logger.info("order form installed on WhatsApp number", { phoneNumberId, flowId });
    return flowId;
  } catch (err) {
    const error = err instanceof Error ? err.message.slice(0, 500) : "unknown";
    logger.error("could not install the order form", { phoneNumberId, reason: error });
    await save({ published: false, error }).catch(() => undefined);
    return null;
  }
}

/** Installs the form on a merchant's number. */
export async function ensureBusinessFlow(phoneNumberId: string): Promise<string | null> {
  const [creds, business] = await Promise.all([
    resolveWaCredsByPhoneNumberId(phoneNumberId),
    prisma.business.findUnique({ where: { waPhoneNumberId: phoneNumberId }, select: { wabaId: true } }),
  ]);
  if (!creds || !business?.wabaId) return null;
  return ensureNumberFlow({ ...creds, wabaId: business.wabaId });
}

/** Installs the form on the shared Confirmly number. */
async function ensureSharedFlow(): Promise<string | null> {
  const e = env();
  if (!e.WHATSAPP_PHONE_NUMBER_ID || !e.WHATSAPP_ACCESS_TOKEN || !e.WHATSAPP_BUSINESS_ACCOUNT_ID) {
    return null;
  }
  return ensureNumberFlow({
    phoneNumberId: e.WHATSAPP_PHONE_NUMBER_ID,
    accessToken: e.WHATSAPP_ACCESS_TOKEN,
    wabaId: e.WHATSAPP_BUSINESS_ACCOUNT_ID,
  });
}

/**
 * The form to send from the number this chat is on. `current` is false for the
 * older form set by WHATSAPP_ORDER_FLOW_ID, which lacks the store greeting and
 * location link.
 */
export async function flowForThisNumber(): Promise<{ flowId: string; current: boolean } | null> {
  const bound = currentWaCreds();
  if (bound) {
    const flowId = await ensureBusinessFlow(bound.phoneNumberId);
    return flowId ? { flowId, current: true } : null;
  }
  const flowId = await ensureSharedFlow();
  if (flowId) return { flowId, current: true };
  const older = env().WHATSAPP_ORDER_FLOW_ID;
  return older ? { flowId: older, current: false } : null;
}

/** Daily: every connected number and the shared one get the current form. */
export async function ensureAllNumberFlows(): Promise<{ ok: number; failed: number }> {
  if (!env().WHATSAPP_FLOW_ENABLED) return { ok: 0, failed: 0 };
  const businesses = await prisma.business.findMany({
    where: { waStatus: "connected", waPhoneNumberId: { not: null } },
    select: { waPhoneNumberId: true },
  });
  let ok = 0;
  let failed = 0;
  // ponytail: one at a time; batch it when hundreds of numbers need an upgrade.
  for (const install of [
    ensureSharedFlow,
    ...businesses.map((b) => () => ensureBusinessFlow(b.waPhoneNumberId!)),
  ]) {
    if (await install().catch(() => null)) ok++;
    else failed++;
  }
  return { ok, failed };
}
