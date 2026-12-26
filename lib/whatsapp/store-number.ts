import "server-only";
import { resolveWhatsAppPublicNumber } from "@/lib/whatsapp/client";
import { runWithWaCreds } from "@/lib/whatsapp/context";
import { resolveWaCredsByBusinessId } from "@/lib/whatsapp/credentials";

export interface StoreNumber {
  /** Digits for wa.me links; null until WhatsApp is set up. */
  digits: string | null;
  /** True when this is the business's own number, not the shared one. */
  own: boolean;
}

/**
 * The WhatsApp number customers should use for a business: its own once
 * connected, else the shared Confirmly number. A number that can't take orders
 * (still connecting, or its access can't be read) is never given out.
 */
export async function resolveStoreNumber(
  businessId: string | null | undefined
): Promise<StoreNumber> {
  const creds = await resolveWaCredsByBusinessId(businessId);
  if (creds) {
    const digits = await runWithWaCreds(creds, resolveWhatsAppPublicNumber).catch(() => null);
    if (digits) return { digits, own: true };
  }
  return { digits: await resolveWhatsAppPublicNumber().catch(() => null), own: false };
}
