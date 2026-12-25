import "server-only";
import { Prisma, type ShipmentStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { logger } from "@/lib/logger";
import { sendToCustomer } from "@/lib/orders/outbound";
import { recentPin } from "@/lib/orders/distance-delivery";
import {
  bookGiglShipment,
  getGiglPrice,
  giglConfigured,
  trackGiglShipment,
  GiglError,
} from "./client";
import {
  buildBookRequest,
  buildPriceRequest,
  bookedPriceNaira,
  mapTrackingStatus,
  GIGL_ZONE_LABEL,
} from "./map";

/**
 * GIGL shipment orchestration: turn a paid order into a booked courier
 * shipment (Waybill), then keep its tracking up to date. Pure HTTP + mapping
 * live in client.ts / map.ts; this layer owns persistence and WhatsApp notify.
 */

export class ShipmentError extends Error {
  constructor(
    message: string,
    public readonly status: number
  ) {
    super(message);
    this.name = "ShipmentError";
  }
}

/**
 * Live GIGL quote for a store → customer-pin delivery, in kobo. Uses one
 * default parcel (CBM-billed account); the real items are priced again at
 * booking. Returns null when GIGL is off or the quote fails — callers fall
 * back to the merchant's own zones.
 */
export async function quoteGiglDelivery(input: {
  sender: { latitude: number | null; longitude: number | null; address?: string | null };
  receiver: { latitude: number | null; longitude: number | null; address?: string | null };
  valueKobo?: number;
}): Promise<{ feeKobo: number } | null> {
  if (!giglConfigured()) return null;
  try {
    const req = buildPriceRequest({
      sender: { ...input.sender, address: input.sender.address ?? null },
      receiver: { ...input.receiver, address: input.receiver.address ?? null },
      items: [{ name: "Order", quantity: 1, valueKobo: input.valueKobo }],
    });
    const price = await getGiglPrice(req);
    if (typeof price.GrandTotal !== "number") return null;
    return { feeKobo: Math.round(price.GrandTotal * 100) };
  } catch (err) {
    logger.warn("gigl quote failed", {
      reason: err instanceof Error ? err.message : "unknown",
    });
    return null;
  }
}

/** Can this store use the courier at all? */
export async function courierAvailable(merchantId: string): Promise<boolean> {
  if (!giglConfigured()) return false;
  const store = await prisma.merchant.findUnique({
    where: { id: merchantId },
    select: { storeLatitude: true, storeLongitude: true },
  });
  return store?.storeLatitude != null && store.storeLongitude != null;
}

/** Courier price from the store to the customer's last location, or null. */
export async function quoteCourierForCustomer(
  merchantId: string,
  customerId: string,
  valueKobo?: number
): Promise<{ feeKobo: number; latitude: number; longitude: number } | null> {
  if (!giglConfigured()) return null;
  const [store, customer] = await Promise.all([
    prisma.merchant.findUnique({
      where: { id: merchantId },
      select: { storeLatitude: true, storeLongitude: true, address: true },
    }),
    prisma.customer.findFirst({
      where: { id: customerId, merchantId },
      select: {
        lastLatitude: true,
        lastLongitude: true,
        lastLocationLabel: true,
        lastLocationAt: true,
      },
    }),
  ]);
  const pin = recentPin(customer);
  if (!pin || store?.storeLatitude == null || store.storeLongitude == null) return null;
  const quote = await quoteGiglDelivery({
    sender: {
      latitude: store.storeLatitude,
      longitude: store.storeLongitude,
      address: store.address,
    },
    receiver: { latitude: pin.latitude, longitude: pin.longitude, address: pin.label },
    valueKobo,
  });
  return quote && { ...quote, latitude: pin.latitude, longitude: pin.longitude };
}

/**
 * Auto-books a shipment right after payment when the customer chose GIGL
 * courier at checkout (deliveryZone === GIGL_ZONE_LABEL). Best-effort — never
 * throws into the payment path. ponytail: keys off the stored zone label
 * instead of a new Order column.
 */
export async function maybeAutoBookShipment(orderId: string | null): Promise<void> {
  if (!orderId || !giglConfigured()) return;
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: { deliveryZone: true, shipment: { select: { id: true } } },
  });
  if (!order || order.shipment || order.deliveryZone !== GIGL_ZONE_LABEL) return;
  await bookShipmentForOrder(orderId).catch((err) => {
    logger.warn("gigl auto-book failed", {
      orderId,
      reason: err instanceof Error ? err.message : "unknown",
    });
  });
}

/**
 * Books a GIGL shipment for a paid order (idempotent — returns the existing
 * shipment if already booked). Requires store + delivery coordinates and the
 * GIGL credentials. Best-effort WhatsApp notify of the waybill to the customer.
 */
export async function bookShipmentForOrder(orderId: string) {
  if (!giglConfigured()) {
    throw new ShipmentError("GIGL is not configured", 503);
  }

  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: { items: true, customer: true, merchant: true, shipment: true },
  });
  if (!order) throw new ShipmentError("order not found", 404);

  if (order.shipment?.waybill) {
    return order.shipment; // already booked — idempotent
  }
  if (order.fulfilmentStatus === "AWAITING_PAYMENT" || !order.paidAt) {
    throw new ShipmentError("order is not paid yet", 409);
  }

  const m = order.merchant;
  if (m.storeLatitude == null || m.storeLongitude == null || !m.phoneNumber) {
    throw new ShipmentError(
      "set the store location and phone number before booking a courier",
      422
    );
  }
  if (order.deliveryLatitude == null || order.deliveryLongitude == null) {
    throw new ShipmentError(
      "this order has no delivery location pin to book against",
      422
    );
  }

  const req = buildBookRequest({
    sender: {
      name: m.name,
      phone: m.phoneNumber,
      latitude: m.storeLatitude,
      longitude: m.storeLongitude,
      address: m.address,
    },
    receiver: {
      name: order.customer.name ?? order.customer.phoneNumber,
      phone: order.customer.phoneNumber,
      latitude: order.deliveryLatitude,
      longitude: order.deliveryLongitude,
      address: order.deliveryAddress,
    },
    items: order.items.map((i) => ({
      name: i.productNameSnapshot,
      quantity: i.quantity,
      valueKobo: i.lineTotalKobo,
    })),
  });

  let result: Record<string, unknown>;
  try {
    result = (await bookGiglShipment(req)) as Record<string, unknown>;
  } catch (err) {
    const detail =
      err instanceof GiglError && err.body ? err.body : (err as Error).message;
    logger.warn("gigl booking failed", { orderId, detail });
    throw new ShipmentError(`courier booking failed: ${detail}`, 502);
  }

  const waybill =
    typeof result.Waybill === "string" ? result.Waybill : null;
  if (!waybill) {
    throw new ShipmentError("courier returned no waybill", 502);
  }
  const priceNaira = bookedPriceNaira(result);

  const shipment = await prisma.shipment.upsert({
    where: { orderId },
    create: {
      orderId,
      merchantId: order.merchantId,
      provider: "GIGL",
      status: "BOOKED",
      waybill,
      priceKobo: priceNaira != null ? Math.round(priceNaira * 100) : null,
      bookingRaw: result as Prisma.InputJsonValue,
      bookedAt: new Date(),
    },
    update: {
      status: "BOOKED",
      waybill,
      priceKobo: priceNaira != null ? Math.round(priceNaira * 100) : null,
      bookingRaw: result as Prisma.InputJsonValue,
      bookedAt: new Date(),
    },
  });

  // Best-effort: tell the customer their waybill. Never fails the booking
  // (e.g. the 24h WhatsApp window may be closed).
  await sendToCustomer({
    merchantId: order.merchantId,
    customer: order.customer,
    conversationId: order.conversationId,
    kind: "text",
    text: `📦 Your order *${order.reference}* is booked with GIG Logistics.\nWaybill: *${waybill}*\nWe'll keep you posted as it moves.`,
  }).catch((err) => {
    logger.warn("gigl waybill notify failed", {
      orderId,
      reason: err instanceof Error ? err.message : "unknown",
    });
  });

  return shipment;
}

/**
 * Refreshes tracking for a booked shipment: pulls GIGL scans, appends any new
 * ones, and advances the shipment status. Returns the shipment with trackings.
 */
export async function refreshShipmentTracking(shipmentId: string) {
  const shipment = await prisma.shipment.findUnique({
    where: { id: shipmentId },
    include: { trackings: { orderBy: { occurredAt: "asc" } } },
  });
  if (!shipment) throw new ShipmentError("shipment not found", 404);
  if (!shipment.waybill) throw new ShipmentError("shipment is not booked", 409);

  let scans: Array<{
    DateTime?: string;
    Status?: string;
    ScanStatusReason?: string;
  }> = [];
  try {
    const tracking = await trackGiglShipment(shipment.waybill);
    scans = tracking?.[0]?.MobileShipmentTrackings ?? [];
  } catch (err) {
    const detail =
      err instanceof GiglError && err.body ? err.body : (err as Error).message;
    throw new ShipmentError(`tracking failed: ${detail}`, 502);
  }

  // Append only scans we haven't stored (dedupe by code + occurredAt).
  const seen = new Set(
    shipment.trackings.map(
      (t) => `${t.statusCode}|${t.occurredAt?.toISOString() ?? ""}`
    )
  );
  let latestStatus: ShipmentStatus | null = null;
  for (const scan of scans) {
    const code = scan.Status ?? "";
    const occurredAt = scan.DateTime ? new Date(scan.DateTime) : null;
    const key = `${code}|${occurredAt?.toISOString() ?? ""}`;
    if (code && !seen.has(key)) {
      seen.add(key);
      await prisma.shipmentTracking.create({
        data: {
          shipmentId: shipment.id,
          statusCode: code,
          reason: scan.ScanStatusReason ?? null,
          occurredAt,
        },
      });
    }
    const mapped = mapTrackingStatus(code) ?? mapTrackingStatus(scan.ScanStatusReason);
    if (mapped) latestStatus = mapped;
  }

  const lastScan = scans[scans.length - 1];
  const updated = await prisma.shipment.update({
    where: { id: shipment.id },
    data: {
      ...(latestStatus ? { status: latestStatus } : {}),
      ...(lastScan?.Status ? { courierStatusCode: lastScan.Status } : {}),
    },
    include: { trackings: { orderBy: { occurredAt: "asc" } } },
  });
  return updated;
}
