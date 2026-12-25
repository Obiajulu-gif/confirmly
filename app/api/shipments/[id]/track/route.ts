import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { canAccessBranch, getBusinessSession } from "@/lib/authz/business-access";
import { refreshShipmentTracking, ShipmentError } from "@/lib/gigl/service";

export const runtime = "nodejs";

/** Refreshes GIGL tracking for a shipment (merchant-driven, branch-scoped). */
export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getBusinessSession();
  if (!session) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const { id } = await params;
  const shipment = await prisma.shipment.findUnique({
    where: { id },
    select: { merchantId: true },
  });
  if (!shipment || !(await canAccessBranch(session, shipment.merchantId))) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }

  try {
    const updated = await refreshShipmentTracking(id);
    return NextResponse.json({
      ok: true,
      status: updated.status,
      trackings: updated.trackings.map((t) => ({
        statusCode: t.statusCode,
        reason: t.reason,
        occurredAt: t.occurredAt,
      })),
    });
  } catch (err) {
    if (err instanceof ShipmentError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }
}
