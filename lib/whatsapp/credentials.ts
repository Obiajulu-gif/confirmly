import "server-only";
import { prisma } from "@/lib/db";
import { decryptString } from "@/lib/crypto";
import { logger } from "@/lib/logger";
import {
  currentWaCreds,
  runWithWaCreds,
  senderIsBound,
  storeScope,
  type WaCreds,
} from "@/lib/whatsapp/context";
import { resolveWhatsAppPublicNumber } from "@/lib/whatsapp/client";

/**
 * Resolves per-business WhatsApp sender credentials. Returns null when the
 * business is not on its own number (stay on the shared Confirmly number) or
 * when anything goes wrong — callers fall back to env, so a missing migration
 * or a decrypt failure can never break live ordering.
 */

type BusinessWaRow = {
  id: string;
  waPhoneNumberId: string | null;
  waDisplayNumber: string | null;
  waAccessTokenEnc: string | null;
  waStatus: string;
};

function toCreds(row: BusinessWaRow | null): WaCreds | null {
  if (!row) return null;
  if (row.waStatus !== "connected") return null;
  if (!row.waPhoneNumberId || !row.waAccessTokenEnc) return null;
  let accessToken: string;
  try {
    accessToken = decryptString(row.waAccessTokenEnc);
  } catch (err) {
    logger.error("could not decrypt business WhatsApp token", {
      businessId: row.id,
      reason: err instanceof Error ? err.message : "unknown",
    });
    return null;
  }
  return {
    phoneNumberId: row.waPhoneNumberId,
    accessToken,
    businessId: row.id,
    displayNumber: row.waDisplayNumber ?? undefined,
  };
}

const SELECT = {
  id: true,
  waPhoneNumberId: true,
  waDisplayNumber: true,
  waAccessTokenEnc: true,
  waStatus: true,
} as const;

/** Creds for the business that owns an inbound number, or null for shared. */
export async function resolveWaCredsByPhoneNumberId(
  phoneNumberId: string | null | undefined
): Promise<WaCreds | null> {
  if (!phoneNumberId) return null;
  try {
    const row = await prisma.business.findUnique({
      where: { waPhoneNumberId: phoneNumberId },
      select: SELECT,
    });
    return toCreds(row);
  } catch (err) {
    // Missing column (migration not yet deployed) or any DB error: fall back.
    logger.warn("resolveWaCredsByPhoneNumberId failed; using shared number", {
      reason: err instanceof Error ? err.message : "unknown",
    });
    return null;
  }
}

/**
 * Sends to a customer from the number they last used with this store. Inside a
 * webhook the sender is already chosen; everywhere else (payments, dashboard,
 * crons) it is looked up here.
 */
export async function withCustomerSender<T>(
  merchantId: string,
  waId: string,
  fn: () => Promise<T>
): Promise<T> {
  if (senderIsBound()) return fn();
  const customer = await prisma.customer.findUnique({
    where: { merchantId_waId: { merchantId, waId } },
    select: { waPhoneNumberId: true },
  });
  const creds = await resolveWaCredsByPhoneNumberId(customer?.waPhoneNumberId);
  return runWithWaCreds(creds, fn);
}

/** Remembers which number a customer just wrote to. Best-effort. */
export async function rememberCustomerNumber(waId: string): Promise<void> {
  const creds = currentWaCreds();
  try {
    if (creds?.businessId) {
      await prisma.customer.updateMany({
        where: { waId, merchant: { businessId: creds.businessId } },
        data: { waPhoneNumberId: creds.phoneNumberId },
      });
      return;
    }
    const session = await prisma.waSession.findUnique({ where: { waId } });
    if (!session?.activeMerchantId) return;
    await prisma.customer.updateMany({
      where: { waId, merchantId: session.activeMerchantId },
      data: { waPhoneNumberId: null },
    });
  } catch (err) {
    logger.warn("could not remember the customer's WhatsApp number", {
      reason: err instanceof Error ? err.message : "unknown",
    });
  }
}

/** The business's only open store, when this chat is on its own number. */
export async function onlyStoreOnThisNumber() {
  if (!currentWaCreds()?.businessId) return null;
  const stores = await prisma.merchant.findMany({
    where: storeScope(),
    take: 2,
    select: { id: true, name: true, category: true, storeCode: true },
  });
  return stores.length === 1 ? stores[0]! : null;
}

export const OWN_NUMBER_SELECT = { waStatus: true, waDisplayNumber: true } as const;

/** The number customers should message: the business's own, else the shared one. */
export async function publicNumberFor(
  business: { waStatus: string; waDisplayNumber: string | null } | null | undefined
): Promise<string | null> {
  const own =
    business?.waStatus === "connected"
      ? (business.waDisplayNumber ?? "").replace(/\D/g, "")
      : "";
  return own.length >= 7 ? own : resolveWhatsAppPublicNumber().catch(() => null);
}
