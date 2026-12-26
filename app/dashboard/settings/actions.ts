"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireBranchAccess } from "@/lib/authz/business-access";
import { can } from "@/lib/authz/policy";
import { BIZ_AUDIT, recordBusinessAudit } from "@/lib/business/audit";
import { prisma } from "@/lib/db";

export interface StoreNameState {
  error: string | null;
  ok: boolean;
}

const nameSchema = z
  .string()
  // Invisible characters could make one store look like another.
  .transform((v) => v.replace(/[\p{Cc}\p{Cf}]/gu, " ").replace(/\s+/g, " ").trim())
  .pipe(
    z
      .string()
      .min(2, "Enter at least 2 letters.")
      .max(100, "Keep the name under 100 letters.")
      .regex(/[\p{L}\p{N}]/u, "Use letters or numbers in the name.")
  );

/**
 * Renames one store. The store code, link and QR codes stay the same, and so
 * does the registered business name that admins compare with bank accounts.
 */
export async function saveStoreNameAction(
  _prev: StoreNameState,
  formData: FormData
): Promise<StoreNameState> {
  const storeId = String(formData.get("storeId") ?? "");
  const session = await requireBranchAccess(storeId).catch(() => null);
  if (!session || !can(session.role, "change_business_settings")) {
    return { error: "Only the store owner can change the name.", ok: false };
  }
  const parsed = nameSchema.safeParse(formData.get("name") ?? "");
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Check the name.", ok: false };
  }
  const name = parsed.data;

  await prisma.$transaction(async (tx) => {
    const store = await tx.merchant.findUniqueOrThrow({
      where: { id: storeId },
      select: { name: true },
    });
    if (store.name === name) return;
    await tx.merchant.update({ where: { id: storeId }, data: { name } });
    await recordBusinessAudit({
      businessId: session.businessId,
      event: BIZ_AUDIT.STORE_RENAMED,
      actorUserId: session.userId,
      branchId: storeId,
      metadata: { from: store.name, to: name },
      tx,
    });
  });

  revalidatePath("/", "layout");
  return { error: null, ok: true };
}
