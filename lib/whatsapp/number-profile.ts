import "server-only";
import { env } from "@/lib/env";
import type { WaCreds } from "@/lib/whatsapp/context";

/** What customers see when they tap a merchant's number in WhatsApp. */
export interface NumberProfile {
  about: string;
  description: string;
  photoUrl: string | null;
}

/** Meta's reason, safe to show the merchant. */
export class NumberProfileError extends Error {}

const url = (path: string) =>
  `https://graph.facebook.com/${env().WHATSAPP_GRAPH_VERSION}/${path}`;

async function call(path: string, init: RequestInit): Promise<Record<string, unknown>> {
  const res = await fetch(url(path), {
    ...init,
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const error = (data.error ?? {}) as { message?: string; error_user_msg?: string };
    throw new NumberProfileError(error.error_user_msg ?? error.message ?? `HTTP ${res.status}`);
  }
  return data;
}

export async function getNumberProfile(creds: WaCreds): Promise<NumberProfile> {
  const data = await call(
    `${creds.phoneNumberId}/whatsapp_business_profile?fields=about,description,profile_picture_url`,
    { headers: { Authorization: `Bearer ${creds.accessToken}` } }
  );
  const row = ((data.data as Array<Record<string, string>> | undefined) ?? [])[0] ?? {};
  return {
    about: row.about ?? "",
    description: row.description ?? "",
    photoUrl: row.profile_picture_url ?? null,
  };
}

/** Uploads a JPEG to Meta and returns the handle a profile photo is set with. */
async function uploadPhoto(jpeg: Buffer, token: string): Promise<string> {
  const appId = env().WHATSAPP_APP_ID;
  if (!appId) throw new NumberProfileError("Photo upload is not set up.");
  const session = await call(`${appId}/uploads?file_length=${jpeg.length}&file_type=image/jpeg`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
  });
  const sent = await call(String(session.id), {
    method: "POST",
    headers: { Authorization: `OAuth ${token}`, file_offset: "0" },
    body: new Uint8Array(jpeg),
  });
  if (typeof sent.h !== "string") throw new NumberProfileError("Meta did not accept the photo.");
  return sent.h;
}

export async function updateNumberProfile(
  creds: WaCreds,
  input: { about: string; description: string; photo: Buffer | null }
): Promise<void> {
  let handle: string | null = null;
  if (input.photo) {
    const sharp = (await import("sharp")).default;
    // Whole logo on white: WhatsApp crops to a circle, so never crop it first.
    const jpeg = await sharp(input.photo)
      .rotate()
      .resize(640, 640, { fit: "contain", background: "#ffffff" })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 88 })
      .toBuffer()
      .catch(() => {
        throw new NumberProfileError("That file is not a picture we can read. Use a JPG or PNG.");
      });
    handle = await uploadPhoto(jpeg, creds.accessToken);
  }
  await call(`${creds.phoneNumberId}/whatsapp_business_profile`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${creds.accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      // Meta rejects an empty "about", so blank means "leave it".
      ...(input.about ? { about: input.about } : {}),
      description: input.description,
      ...(handle ? { profile_picture_handle: handle } : {}),
    }),
  });
}
