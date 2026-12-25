import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { canAccessBranch, getBusinessSession } from "@/lib/authz/business-access";
import { bookShipmentForOrder, ShipmentError } from "@/lib/gigl/service";

export const runtime = "nodejs";

/**
 * Books a GIGL courier shipment for the order (merchant-driven, branch-scoped).
 * Idempotent: a second call returns the already-booked shipment.
 */
export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getBusinessSession();
  if (!session) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const { id } = await params;
  const order = await prisma.order.findUnique({
    where: { id },
    select: { merchantId: true },
  });
  if (!order || !(await canAccessBranch(session, order.merchantId))) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }

  try {
    const shipment = await bookShipmentForOrder(id);
    return NextResponse.json({
      ok: true,
      waybill: shipment.waybill,
      status: shipment.status,
      priceKobo: shipment.priceKobo,
    });
  } catch (err) {
    if (err instanceof ShipmentError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }
}
