"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireBranchAccess } from "@/lib/authz/business-access";
import { can } from "@/lib/authz/policy";
import { BIZ_AUDIT, recordBusinessAudit } from "@/lib/business/audit";
import { prisma } from "@/lib/db";
import { changeStoreCode } from "@/lib/merchants/store-code";
import { sharedRateLimit } from "@/lib/shared-rate-limit";

export interface StoreNameState {
  error: string | null;
  ok: boolean;
  /** The store code after saving. */
  storeCode?: string;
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
 * Renames one store and gives it a matching store code. Old codes keep working.
 * The registered business name that admins compare with bank accounts stays.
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

  // Each rename keeps a code for good, so nobody can collect them.
  const limited = await sharedRateLimit(`rename-store:${storeId}`, {
    limit: 10,
    windowMs: 24 * 60 * 60_000,
  });
  if (!limited.ok) {
    return { error: "You've changed this name a lot today. Try again tomorrow.", ok: false };
  }

  const storeCode = await prisma.$transaction(async (tx) => {
    // One change at a time per store, so a double click can't use two codes.
    await tx.$queryRaw`SELECT id FROM "Merchant" WHERE id = ${storeId} FOR UPDATE`;
    const store = await tx.merchant.findUniqueOrThrow({
      where: { id: storeId },
      select: { id: true, name: true, storeCode: true },
    });
    const code = await changeStoreCode(tx, store, name);
    if (store.name === name && store.storeCode === code) return code;
    await tx.merchant.update({ where: { id: storeId }, data: { name } });
    await recordBusinessAudit({
      businessId: session.businessId,
      event: BIZ_AUDIT.STORE_RENAMED,
      actorUserId: session.userId,
      branchId: storeId,
      metadata: { from: store.name, to: name, oldCode: store.storeCode, newCode: code },
      tx,
    });
    return code;
  }, { maxWait: 10_000, timeout: 30_000 });

  revalidatePath("/", "layout");
  return { error: null, ok: true, storeCode };
}
