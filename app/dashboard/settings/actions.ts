"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { accessErrorStatus, requireMerchantRole } from "@/lib/authz/business-access";
import { BIZ_AUDIT, recordBusinessAudit } from "@/lib/business/audit";
import { getBranchContext } from "@/lib/business/scope";
import { prisma } from "@/lib/db";

export interface NameState {
  error: string | null;
  ok: boolean;
}

const name = z.string().trim().min(2, "Use at least 2 letters.").max(100, "Use 100 letters or fewer.");

/**
 * Renames the store that is open, and the business. With one store they are
 * the same thing to the merchant, so the form sends one name for both. The
 * store code and links stay as they are, so printed QR codes keep working.
 */
export async function saveNamesAction(_prev: NameState, formData: FormData): Promise<NameState> {
  let session;
  try {
    session = await requireMerchantRole();
  } catch (err) {
    if (accessErrorStatus(err)) return { error: "Only the business owner can change this.", ok: false };
    throw err;
  }
  const ctx = await getBranchContext();
  if (!ctx) return { error: "Sign in again to save this.", ok: false };

  const store = name.safeParse(formData.get("storeName"));
  const business = name.safeParse(formData.get("businessName") ?? formData.get("storeName"));
  const problem = store.error ?? business.error;
  if (!store.success || !business.success) {
    return { error: problem?.issues[0]?.message ?? "Check the name.", ok: false };
  }

  await prisma.$transaction(async (tx) => {
    // Scoped by business, so a store outside it can never be renamed.
    await tx.merchant.updateMany({
      where: { id: ctx.branchId, businessId: session.businessId },
      data: { name: store.data },
    });
    await tx.business.update({
      where: { id: session.businessId },
      data: { name: business.data },
    });
    await recordBusinessAudit({
      businessId: session.businessId,
      event: BIZ_AUDIT.NAME_CHANGED,
      actorUserId: session.userId,
      branchId: ctx.branchId,
      metadata: { store: store.data, business: business.data },
      tx,
    });
  });
  revalidatePath("/dashboard", "layout");
  return { error: null, ok: true };
}
