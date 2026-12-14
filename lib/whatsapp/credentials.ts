import "server-only";
import { prisma } from "@/lib/db";
import { decryptString } from "@/lib/crypto";
import { logger } from "@/lib/logger";
import type { WaCreds } from "@/lib/whatsapp/context";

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

/** Creds for a specific business (outbound: order updates, receipts, nudges). */
export async function resolveWaCredsByBusinessId(
  businessId: string | null | undefined
): Promise<WaCreds | null> {
  if (!businessId) return null;
  try {
    const row = await prisma.business.findUnique({
      where: { id: businessId },
      select: SELECT,
    });
    return toCreds(row);
  } catch (err) {
    logger.warn("resolveWaCredsByBusinessId failed; using shared number", {
      reason: err instanceof Error ? err.message : "unknown",
    });
    return null;
  }
}
