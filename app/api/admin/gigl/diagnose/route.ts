import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getAdminSession } from "@/lib/auth";
import {
  giglConfigured,
  getGiglPrice,
  listGiglStations,
  GiglError,
} from "@/lib/gigl/client";
import { buildPriceRequest } from "@/lib/gigl/map";
import { logger } from "@/lib/logger";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Admin-only live check of the GIGL integration. Confirms auth, the response
 * envelope, the station directory, and a sample quote — so we can read the real
 * enum values and price units before wiring the customer-facing flow. Returns
 * no secrets; the token never leaves the server.
 *
 * GET /api/admin/gigl/diagnose  (ADMIN_EMAILS only)
 */
export async function GET() {
  const session = await getAdminSession();
  if (!session) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  if (!giglConfigured()) {
    return NextResponse.json(
      { error: "GIGL not configured — set GIGL_EMAIL and GIGL_PASSWORD" },
      { status: 503 }
    );
  }

  const out: Record<string, unknown> = {};
  try {
    const stations = await listGiglStations();
    out.auth = "ok";
    out.stationCount = Array.isArray(stations) ? stations.length : null;
    out.sampleStations = Array.isArray(stations)
      ? stations.slice(0, 3).map((s) => ({
          StationId: s.StationId,
          StationName: s.StationName,
          StateName: s.StateName,
        }))
      : stations;
  } catch (err) {
    return NextResponse.json(
      { step: "auth/stations", error: err instanceof Error ? err.message : "failed" },
      { status: 502 }
    );
  }

  try {
    // Sample: Lagos (Ikeja) -> Abuja (Wuse), one 1 kg item.
    const req = buildPriceRequest({
      sender: { latitude: 6.6018, longitude: 3.3515, address: "Ikeja, Lagos" },
      receiver: { latitude: 9.0765, longitude: 7.3986, address: "Wuse, Abuja" },
      items: [{ name: "Sample item", quantity: 1, valueKobo: 500_000 }],
    });
    const price = await getGiglPrice(req);
    out.samplePrice = price; // raw, so we can read GrandTotal + units
    out.request = req;
    logger.info("gigl diagnose ok", {
      stations: out.stationCount,
      grandTotal: price?.GrandTotal,
    });
  } catch (err) {
    out.priceError = err instanceof Error ? err.message : "failed";
    // Surface GIGL's actual error body so we can read the real 400 reason
    // (which field/enum it rejects) before wiring the customer-facing flow.
    if (err instanceof GiglError && err.body) out.priceErrorBody = err.body;
    out.request = buildPriceRequest({
      sender: { latitude: 6.6018, longitude: 3.3515, address: "Ikeja, Lagos" },
      receiver: { latitude: 9.0765, longitude: 7.3986, address: "Wuse, Abuja" },
      items: [{ name: "Sample item", quantity: 1, valueKobo: 500_000 }],
    });
  }

  // Merchant readiness: the courier row only shows for stores with coordinates.
  try {
    const merchants = await prisma.merchant.findMany({
      select: {
        name: true,
        active: true,
        storeLatitude: true,
        storeLongitude: true,
      },
      orderBy: { name: "asc" },
    });
    out.merchants = merchants.map((m) => ({
      name: m.name,
      active: m.active,
      hasStoreCoords: m.storeLatitude != null && m.storeLongitude != null,
    }));
    out.merchantsWithStoreCoords = merchants.filter(
      (m) => m.storeLatitude != null && m.storeLongitude != null
    ).length;
  } catch (err) {
    out.merchantsError = err instanceof Error ? err.message : "failed";
  }

  return NextResponse.json(out);
}
