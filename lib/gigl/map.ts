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
  /** kg; GIGL requires a weight on non-volumetric items. Defaults to 1. */
  weightKg?: number;
}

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
    // GIGL rejects a non-volumetric item with no weight; default to 1 kg.
    Weight: l.weightKg && l.weightKg > 0 ? l.weightKg : 1,
    IsVolumetric: false,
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
