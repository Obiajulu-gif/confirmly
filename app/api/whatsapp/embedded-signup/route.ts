import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  accessErrorStatus,
  requireMerchantRole,
} from "@/lib/authz/business-access";
import {
  connectBusinessNumber,
  EmbeddedSignupError,
  embeddedSignupConfigured,
} from "@/lib/whatsapp/embedded-signup";
import { logger } from "@/lib/logger";

export const runtime = "nodejs";

const bodySchema = z.object({
  code: z.string().min(1),
  // Both go into Graph API paths, so digits only.
  phoneNumberId: z.string().regex(/^\d{5,30}$/),
  wabaId: z.string().regex(/^\d{5,30}$/),
  numberProvider: z.string().min(1).optional(),
});

/**
 * Completes WhatsApp Embedded Signup for the caller's business. Only a Merchant
 * (owner) may connect the business number. The browser posts the code + ids it
 * received from Meta's popup; the server exchanges, registers, subscribes and
 * stores the encrypted token.
 */
export async function POST(request: NextRequest) {
  if (!embeddedSignupConfigured()) {
    return NextResponse.json(
      { error: "Embedded Signup is not configured yet" },
      { status: 503 }
    );
  }

  let session;
  try {
    session = await requireMerchantRole();
  } catch (err) {
    const status = accessErrorStatus(err);
    if (status) return NextResponse.json({ error: "forbidden" }, { status });
    throw err;
  }

  const json = await request.json().catch(() => null);
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid request" }, { status: 400 });
  }

  try {
    const result = await connectBusinessNumber(session.businessId, parsed.data);
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    if (err instanceof EmbeddedSignupError) {
      logger.warn("embedded signup failed", {
        businessId: session.businessId,
        step: err.step,
      });
      return NextResponse.json(
        { error: err.message, step: err.step },
        { status: err.status }
      );
    }
    throw err;
  }
}
