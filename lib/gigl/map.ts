import type {
  GiglBookRequest,
  GiglPriceRequest,
  GiglShipmentItem,
} from "./client";

/**
 * Pure mappers from Confirmly's domain to GIGL request bodies. Kept separate
 * from the HTTP client so they are unit-testable without network or env.
 */

export class GiglMappingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GiglMappingError";
  }
}

export interface OriginAddress {
  latitude: number | null | undefined;
  longitude: number | null | undefined;
  address: string | null | undefined;
}

export interface OrderLine {
  name: string;
  quantity: number;
  /** kobo; GIGL takes item value for insurance. */
  valueKobo?: number;
  /** kg; GIGL requires a weight. Defaults to 1. */
  weightKg?: number;
  /** cm; GIGL bills by CBM, so dimensions are required. Default parcel used. */
  lengthCm?: number;
  widthCm?: number;
  heightCm?: number;
}

/** Default parcel size (cm) when an order line carries no dimensions. */
const DEFAULT_PARCEL_CM = { length: 30, width: 20, height: 10 };

/** Sentinel delivery-option id + stored zone label for a GIGL courier order. */
export const GIGL_ZONE_ID = "GIGL";
export const GIGL_ZONE_LABEL = "GIG Logistics courier";

export interface PriceInput {
  sender: OriginAddress;
  receiver: OriginAddress;
  items: OrderLine[];
  vehicleType?: number;
}

function requireCoords(a: OriginAddress, which: "sender" | "receiver") {
  if (
    typeof a.latitude !== "number" ||
    typeof a.longitude !== "number" ||
    Number.isNaN(a.latitude) ||
    Number.isNaN(a.longitude)
  ) {
    throw new GiglMappingError(
      `${which} location (latitude/longitude) is required for a GIGL quote`
    );
  }
}

function toItems(lines: OrderLine[]): GiglShipmentItem[] {
  if (lines.length === 0) {
    throw new GiglMappingError("at least one shipment item is required");
  }
  return lines.map((l) => ({
    Quantity: Math.max(1, Math.trunc(l.quantity)),
    ShipmentType: 1,
    Weight: l.weightKg && l.weightKg > 0 ? l.weightKg : 1,
    // This GIGL account bills by CBM — items must be volumetric with dims,
    // otherwise /price/v3 returns 400 ("IsVolumetric must be true for CBM").
    IsVolumetric: true,
    Length:
      l.lengthCm && l.lengthCm > 0 ? l.lengthCm : DEFAULT_PARCEL_CM.length,
    Width: l.widthCm && l.widthCm > 0 ? l.widthCm : DEFAULT_PARCEL_CM.width,
    Height:
      l.heightCm && l.heightCm > 0 ? l.heightCm : DEFAULT_PARCEL_CM.height,
    ItemName: l.name,
    // GIGL Value is in naira; kobo/100. Omit when not priced.
    ...(l.valueKobo ? { Value: Math.round(l.valueKobo / 100) } : {}),
  }));
}

/** Builds a /price/v3 request; throws GiglMappingError when coords are missing. */
export function buildPriceRequest(input: PriceInput): GiglPriceRequest {
  requireCoords(input.sender, "sender");
  requireCoords(input.receiver, "receiver");
  return {
    SenderLocation: {
      Latitude: input.sender.latitude as number,
      Longitude: input.sender.longitude as number,
    },
    ReceiverLocation: {
      Latitude: input.receiver.latitude as number,
      Longitude: input.receiver.longitude as number,
    },
    PickUpOptions: 1,
    VehicleType: input.vehicleType ?? 1,
    ShipmentItems: toItems(input.items),
    ...(input.sender.address ? { SenderAddress: input.sender.address } : {}),
    ...(input.receiver.address
      ? { ReceiverAddress: input.receiver.address }
      : {}),
  };
}

export interface BookInput extends PriceInput {
  sender: OriginAddress & { name: string; phone: string };
  receiver: OriginAddress & { name: string; phone: string };
  isCashOnDelivery?: boolean;
  cashOnDeliveryKobo?: number;
}

/** Builds a /capture/preshipment request. */
export function buildBookRequest(input: BookInput): GiglBookRequest {
  requireCoords(input.sender, "sender");
  requireCoords(input.receiver, "receiver");
  const senderAddress = input.sender.address ?? "";
  const receiverAddress = input.receiver.address ?? "";
  return {
    SenderDetails: {
      SenderName: input.sender.name,
      SenderPhoneNumber: input.sender.phone,
      SenderAddress: senderAddress,
      InputtedSenderAddress: senderAddress,
      SenderLocality: input.sender.address ?? "",
      SenderLocation: {
        Latitude: input.sender.latitude as number,
        Longitude: input.sender.longitude as number,
      },
    },
    ReceiverDetails: {
      ReceiverName: input.receiver.name,
      ReceiverPhoneNumber: input.receiver.phone,
      ReceiverAddress: receiverAddress,
      InputtedReceiverAddress: receiverAddress,
      ReceiverLocation: {
        Latitude: input.receiver.latitude as number,
        Longitude: input.receiver.longitude as number,
      },
    },
    ShipmentDetails: {
      VehicleType: input.vehicleType ?? 1,
      IsCashOnDelivery: Boolean(input.isCashOnDelivery),
      ...(input.isCashOnDelivery && input.cashOnDeliveryKobo
        ? { CashOnDeliveryAmount: Math.round(input.cashOnDeliveryKobo / 100) }
        : {}),
    },
    ShipmentItems: toItems(input.items),
  };
}

// --- tracking / booking response helpers (pure, testable) --------------------

/** Pulls the first numeric field GIGL returns for the booked price (naira). */
export function bookedPriceNaira(
  result: Record<string, unknown>
): number | null {
  for (const key of ["GrandTotal", "Price", "TotalAmount", "Amount", "Total"]) {
    const v = result[key];
    if (typeof v === "number" && Number.isFinite(v)) return v;
  }
  return null;
}

export type CoarseShipmentStatus = "DELIVERED" | "CANCELLED" | "IN_TRANSIT";

/** Maps a GIGL scan status string to our coarse shipment status. */
export function mapTrackingStatus(
  text: string | undefined | null
): CoarseShipmentStatus | null {
  if (!text) return null;
  const t = text.toLowerCase();
  if (/deliver/.test(t)) return "DELIVERED";
  if (/cancel|return|fail/.test(t)) return "CANCELLED";
  if (/transit|pick|depart|arriv|shipped|out for/.test(t)) return "IN_TRANSIT";
  return null;
}
