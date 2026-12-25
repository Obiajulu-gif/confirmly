"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getBranchContext } from "@/lib/business/scope";
import { prisma } from "@/lib/db";
import { findPlace } from "@/lib/geo";

export interface StoreLocationState {
  error: string | null;
  ok: boolean;
}

const schema = z.object({
  location: z.string().trim().max(500),
  address: z.string().trim().max(200),
  phone: z
    .string()
    .trim()
    .max(20)
    .regex(/^(\+?[\d\s()-]{7,})?$/, "Enter a valid phone number."),
});

export async function saveStoreLocationAction(
  _prev: StoreLocationState,
  formData: FormData
): Promise<StoreLocationState> {
  const ctx = await getBranchContext();
  if (!ctx) return { error: "Sign in again to save this.", ok: false };

  const parsed = schema.safeParse({
    location: formData.get("location") ?? "",
    address: formData.get("address") ?? "",
    phone: formData.get("phone") ?? "",
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Check the form.", ok: false };
  }
  const { location, address, phone } = parsed.data;
  const place = await findPlace(location || address);
  if (!place) {
    return {
      error: "Couldn't find that place. Use your current location while at the store, or paste a full Google Maps link.",
      ok: false,
    };
  }
  await prisma.merchant.update({
    where: { id: ctx.branchId },
    data: {
      storeLatitude: place.latitude,
      storeLongitude: place.longitude,
      address: address || null,
      phoneNumber: phone || null,
    },
  });
  revalidatePath("/dashboard", "layout");
  return { error: null, ok: true };
}
