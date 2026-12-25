import { describe, expect, it } from "vitest";
import {
  GiglMappingError,
  buildBookRequest,
  buildPriceRequest,
  bookedPriceNaira,
  mapTrackingStatus,
} from "@/lib/gigl/map";

const lagos = { latitude: 6.4541, longitude: 3.3947, address: "Ikeja, Lagos" };
const abuja = { latitude: 9.0579, longitude: 7.4951, address: "Wuse, Abuja" };

describe("buildPriceRequest", () => {
  it("maps coords, items and addresses", () => {
    const req = buildPriceRequest({
      sender: lagos,
      receiver: abuja,
      items: [{ name: "Shoe", quantity: 2, valueKobo: 1_500_000 }],
    });
    expect(req.SenderLocation).toEqual({ Latitude: 6.4541, Longitude: 3.3947 });
    expect(req.ReceiverLocation.Latitude).toBe(9.0579);
    expect(req.ShipmentItems).toEqual([
      {
        Quantity: 2,
        ShipmentType: 1,
        Weight: 1,
        IsVolumetric: true,
        Length: 30,
        Width: 20,
        Height: 10,
        ItemName: "Shoe",
        Value: 15000,
      },
    ]);
    expect(req.SenderAddress).toBe("Ikeja, Lagos");
    expect(req.VehicleType).toBe(1);
  });

  it("clamps quantity to at least 1 and omits Value when unpriced", () => {
    const req = buildPriceRequest({
      sender: lagos,
      receiver: abuja,
      items: [{ name: "Gift", quantity: 0 }],
    });
    expect(req.ShipmentItems[0]).toEqual({
      Quantity: 1,
      ShipmentType: 1,
      Weight: 1,
      IsVolumetric: true,
      Length: 30,
      Width: 20,
      Height: 10,
      ItemName: "Gift",
    });
  });

  it("throws when a location is missing coordinates", () => {
    expect(() =>
      buildPriceRequest({
        sender: { latitude: null, longitude: null, address: "x" },
        receiver: abuja,
        items: [{ name: "a", quantity: 1 }],
      })
    ).toThrow(GiglMappingError);
  });

  it("throws when there are no items", () => {
    expect(() =>
      buildPriceRequest({ sender: lagos, receiver: abuja, items: [] })
    ).toThrow(/at least one shipment item/);
  });
});

describe("bookedPriceNaira", () => {
  it("returns the first numeric price field, else null", () => {
    expect(bookedPriceNaira({ GrandTotal: 7475.5 })).toBe(7475.5);
    expect(bookedPriceNaira({ Price: 300 })).toBe(300);
    expect(bookedPriceNaira({ Waybill: "ABC", Other: "x" })).toBeNull();
  });
});

describe("mapTrackingStatus", () => {
  it("maps scan text to a coarse status", () => {
    expect(mapTrackingStatus("Shipment Delivered")).toBe("DELIVERED");
    expect(mapTrackingStatus("In Transit to Abuja")).toBe("IN_TRANSIT");
    expect(mapTrackingStatus("Picked up")).toBe("IN_TRANSIT");
    expect(mapTrackingStatus("Cancelled by sender")).toBe("CANCELLED");
    expect(mapTrackingStatus("Manifested")).toBeNull();
    expect(mapTrackingStatus(null)).toBeNull();
  });
});

describe("buildBookRequest", () => {
  it("carries contact details and COD amount in naira", () => {
    const req = buildBookRequest({
      sender: { ...lagos, name: "Shop", phone: "2348000000000" },
      receiver: { ...abuja, name: "Ada", phone: "2348111111111" },
      items: [{ name: "Shoe", quantity: 1 }],
      isCashOnDelivery: true,
      cashOnDeliveryKobo: 2_000_000,
    });
    expect(req.SenderDetails.SenderPhoneNumber).toBe("2348000000000");
    expect(req.ReceiverDetails.ReceiverName).toBe("Ada");
    expect(req.ShipmentDetails.CashOnDeliveryAmount).toBe(20000);
  });
});
