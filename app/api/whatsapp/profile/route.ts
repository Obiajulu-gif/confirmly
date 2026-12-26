import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { accessErrorStatus, requireMerchantRole } from "@/lib/authz/business-access";
import { prisma } from "@/lib/db";
import { logger } from "@/lib/logger";
import { resolveWaCredsByPhoneNumberId } from "@/lib/whatsapp/credentials";
import { NumberProfileError, updateNumberProfile } from "@/lib/whatsapp/number-profile";

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_PHOTO_BYTES = 4 * 1024 * 1024;

const schema = z.object({
  about: z.string().trim().max(139),
  description: z.string().trim().max(512),
  welcome: z.string().trim().max(600),
});

/** Saves how a merchant's own number looks and greets. Owner only. */
export async function POST(request: NextRequest) {
  let session;
  try {
    session = await requireMerchantRole();
  } catch (err) {
    const status = accessErrorStatus(err);
    if (status) return NextResponse.json({ error: "forbidden" }, { status });
    throw err;
  }

  const form = await request.formData().catch(() => null);
  const parsed = schema.safeParse({
    about: form?.get("about") ?? "",
    description: form?.get("description") ?? "",
    welcome: form?.get("welcome") ?? "",
  });
  if (!parsed.success) {
    return NextResponse.json({ error: "One of the boxes is too long." }, { status: 400 });
  }
  const file = form?.get("photo");
  const photo = file instanceof File && file.size > 0 ? file : null;
  if (photo && photo.size > MAX_PHOTO_BYTES) {
    return NextResponse.json({ error: "Use a photo smaller than 4 MB." }, { status: 400 });
  }

  const business = await prisma.business.findUnique({
    where: { id: session.businessId },
    select: { waPhoneNumberId: true },
  });
  const creds = await resolveWaCredsByPhoneNumberId(business?.waPhoneNumberId);
  if (!creds) {
    return NextResponse.json({ error: "Connect your WhatsApp number first." }, { status: 409 });
  }

  const { about, description, welcome } = parsed.data;
  await prisma.business.update({
    where: { id: session.businessId },
    data: { waWelcomeMessage: welcome || null },
  });
  try {
    await updateNumberProfile(creds, {
      about,
      description,
      photo: photo ? Buffer.from(await photo.arrayBuffer()) : null,
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    const reason = err instanceof NumberProfileError ? err.message : "WhatsApp did not answer.";
    logger.warn("whatsapp profile update failed", { businessId: session.businessId, reason });
    return NextResponse.json(
      { error: `Your welcome message is saved, but WhatsApp refused the rest: ${reason}` },
      { status: 502 }
    );
  }
}
