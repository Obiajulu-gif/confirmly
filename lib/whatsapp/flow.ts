import "server-only";
import { env, appUrl } from "@/lib/env";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/db";
import { isDistancePricingEnabled, recentPin } from "@/lib/orders/distance-delivery";
import { giglConfigured } from "@/lib/gigl/client";
import { sendFlow, sendLocationRequest } from "@/lib/whatsapp/client";
import { currentWaCreds } from "@/lib/whatsapp/context";
import { listEligibleStores } from "@/lib/whatsapp/flow-screens";
import { createFlowSession } from "@/lib/whatsapp/flow-session";
import { flowForThisNumber } from "@/lib/whatsapp/number-flow";

/** Public banner shown as the Flow launch card header (see public/whatsapp/). */
function orderBannerUrl(): string {
  return `${appUrl().replace(/\/$/, "")}/whatsapp/order-banner.jpg`;
}

/** What the launch card says. The merchant's own greeting wins. */
export function launchCardText(input: {
  name?: string | null;
  welcome?: string | null;
  ownNumber: boolean;
}): string {
  if (!input.name) {
    return (
      "🛍️ *Shop on WhatsApp*\n\nOrder from local stores without leaving the chat. " +
      "Search for a shop or browse the marketplace, pick your items, and pay — all in one place."
    );
  }
  const greeting =
    input.welcome?.trim() ||
    `Welcome to *${input.name}*! 👋\n\nTap *Shop now* to see what we have, order and pay, all in this chat.`;
  return input.ownNumber ? greeting : `${greeting}\n\n_Reply "stores" to see other shops._`;
}

/**
 * Launches the native ordering Flow when this number has one, minting a stored
 * session so the data-exchange endpoint can validate the flow_token. Returns
 * false — without sending anything — when the Flow is disabled, unavailable,
 * or the send fails, so callers fall back to the interactive-list experience
 * in commerce-menu.ts. It never reports success it did not have.
 *
 * The Flow opens with `flow_action: "data_exchange"`: Meta rejects a
 * `navigate` launch (error 131009), and this keeps the launch message tiny
 * because the endpoint serves the first screen on the INIT request.
 */
export async function maybeSendOrderFlow(
  waId: string,
  store?: { merchantId: string; storeName: string } | null
): Promise<boolean> {
  if (!env().WHATSAPP_FLOW_ENABLED) return false;
  const businessId = currentWaCreds()?.businessId;

  try {
    let merchantId = store?.merchantId;
    if (businessId && !merchantId) {
      // On a business's own number there is nothing to choose with one store.
      const stores = await listEligibleStores(businessId);
      if (!stores.length) return false;
      if (stores.length === 1) merchantId = stores[0]!.id;
    }
    const flow = await flowForThisNumber();
    if (!flow) return false;

    const businessFields = { select: { name: true, waWelcomeMessage: true } } as const;
    const merchant = merchantId
      ? await prisma.merchant.findUnique({
          where: { id: merchantId },
          select: { name: true, logoUrl: true, business: businessFields },
        })
      : null;
    const business =
      merchant?.business ??
      (businessId
        ? await prisma.business.findUnique({ where: { id: businessId }, ...businessFields })
        : null);
    const name = merchant?.name ?? business?.name;

    const { token } = await createFlowSession({
      waId,
      merchantId: merchant ? merchantId : null,
      state: {
        ...(flow.current ? { current: true } : {}),
        ...(businessId ? { businessId, businessName: business?.name } : {}),
        ...(merchant ? { merchantId, storeName: merchant.name } : {}),
        senderPhoneNumberId: currentWaCreds()?.phoneNumberId ?? null,
      },
    });
    await sendFlow(waId, {
      flowId: flow.flowId,
      flowToken: token,
      headerImageUrl: merchant?.logoUrl?.startsWith("https://")
        ? merchant.logoUrl
        : orderBannerUrl(),
      bodyText: launchCardText({
        name,
        welcome: business?.waWelcomeMessage,
        ownNumber: Boolean(businessId),
      }),
      cta: "Shop now",
      footerText: "Powered by Confirmly",
      flowAction: "data_exchange",
    });
    logger.info("whatsapp order Flow launched", { waId, store: Boolean(merchant) });
    // The current form asks for the location itself.
    if (merchantId && !flow.current) await maybeAskForLocation(waId, merchantId);
    return true;
  } catch (error) {
    logger.warn("whatsapp order Flow send failed; using interactive fallback", {
      reason: error instanceof Error ? error.message : "unknown",
    });
    return false;
  }
}

/**
 * The older order form can't ask for a location, so when the store can
 * price delivery to a pin — distance-based delivery, or the GIG Logistics
 * courier (store has coordinates + GIGL configured) — and we have no recent
 * pin for this customer, offer WhatsApp's native "Send location" button next
 * to the form. A pin shared before checkout appears in the form's delivery
 * options. Best-effort only.
 */
async function maybeAskForLocation(waId: string, merchantId: string): Promise<void> {
  try {
    const [pricing, customer] = await Promise.all([
      prisma.merchant.findUnique({
        where: { id: merchantId },
        select: {
          storeLatitude: true,
          storeLongitude: true,
          deliveryBaseFeeKobo: true,
          deliveryPerKmKobo: true,
          deliveryMaxKm: true,
        },
      }),
      prisma.customer.findUnique({
        where: { merchantId_waId: { merchantId, waId } },
        select: { lastLatitude: true, lastLongitude: true, lastLocationAt: true },
      }),
    ]);
    if (!pricing || recentPin(customer)) return;
    const hasStoreCoords =
      pricing.storeLatitude != null && pricing.storeLongitude != null;
    const courierAvailable = giglConfigured() && hasStoreCoords;
    if (!isDistancePricingEnabled(pricing) && !courierAvailable) return;
    await sendLocationRequest(
      waId,
      "📍 Need delivery? Tap *Send location* to see the fee. You can choose any place on the map."
    );
  } catch (error) {
    logger.warn("location request send failed", {
      reason: error instanceof Error ? error.message : "unknown",
    });
  }
}
