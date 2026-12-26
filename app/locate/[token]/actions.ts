"use server";

import { prisma } from "@/lib/db";
import { findPlace, saveCustomerPlace } from "@/lib/geo";
import { isFlowSessionUsable } from "@/lib/whatsapp/flow-session";
import { readLocationToken } from "@/lib/whatsapp/locate-link";

export async function shareLocationAction(
  token: string,
  location: string
): Promise<{ error: string | null }> {
  const sessionId = readLocationToken(String(token));
  const session = sessionId
    ? await prisma.whatsAppFlowSession.findUnique({ where: { id: sessionId } })
    : null;
  if (!session?.merchantId || !isFlowSessionUsable(session)) {
    return { error: "This link has expired. Open the order form in WhatsApp again." };
  }
  const place = await findPlace(String(location));
  if (!place) return { error: "Couldn't find that place. Paste a full Google Maps link." };
  await saveCustomerPlace(session.merchantId, session.waId, place);
  return { error: null };
}
