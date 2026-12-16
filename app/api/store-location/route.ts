import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getMerchantSession } from "@/lib/auth";

export const runtime = "nodejs";

/**
 * Merchant sets their store's coordinates (and optional street address). These
 * are the GIGL courier pickup origin and also drive distance-based delivery
 * pricing — without them the courier option can't be quoted.
 */
export async function POST(request: Request) {
  const session = await getMerchantSession();
  if (!session) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const body = (await request.json().catch(() => ({}))) as {
    latitude?: unknown;
    longitude?: unknown;
    address?: unknown;
  };
  const lat = Number(body.latitude);
  const lng = Number(body.longitude);
  if (
    !Number.isFinite(lat) ||
    lat < -90 ||
    lat > 90 ||
    !Number.isFinite(lng) ||
    lng < -180 ||
    lng > 180
  ) {
    return NextResponse.json(
      { error: "Enter a valid latitude (-90 to 90) and longitude (-180 to 180)." },
      { status: 400 }
    );
  }
  const address =
    typeof body.address === "string" ? body.address.trim().slice(0, 200) : null;

  await prisma.merchant.update({
    where: { id: session.merchantId },
    data: {
      storeLatitude: lat,
      storeLongitude: lng,
      ...(address ? { address } : {}),
    },
  });
  return NextResponse.json({ ok: true });
}
