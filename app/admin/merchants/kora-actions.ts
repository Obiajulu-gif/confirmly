"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getAdminSession, reauthenticate } from "@/lib/auth";
import { logger } from "@/lib/logger";
import {
  KoraAccountError,
  markKoraReady,
  reportKoraProblem,
  revealAccountNumber,
  saveKoraReference,
} from "@/lib/merchants/kora-accounts";
import { sharedRateLimit } from "@/lib/shared-rate-limit";

/**
 * Kora payout-account setup. Every action re-checks the platform admin; the
 * two that expose or redirect money also ask for the admin's password.
 */

export interface KoraActionState {
  error: string | null;
  accountNumber: string | null;
}

const OK: KoraActionState = { error: null, accountNumber: null };
const fail = (error: string): KoraActionState => ({ error, accountNumber: null });

const idSchema = z.string().min(1).max(64);

async function run(
  formData: FormData,
  { password }: { password: boolean },
  work: (profileId: string, adminEmail: string) => Promise<KoraActionState>
): Promise<KoraActionState> {
  const admin = await getAdminSession();
  if (!admin) return fail("Your admin session has expired. Sign in again.");
  const id = idSchema.safeParse(formData.get("profileId"));
  if (!id.success) return fail("Refresh the page and try again.");

  if (password) {
    const limited = await sharedRateLimit(`kora-account:${admin.userId}`, {
      limit: 10,
      windowMs: 10 * 60_000,
    });
    if (!limited.ok) {
      return fail(`Too many attempts. Try again in ${limited.retryAfterSeconds}s.`);
    }
    if (!(await reauthenticate(admin.userId, String(formData.get("password") ?? "")))) {
      return fail("That password is wrong.");
    }
  }

  try {
    return await work(id.data, admin.email);
  } catch (err) {
    if (err instanceof KoraAccountError) return fail(err.message);
    logger.error("kora account action failed", {
      profileId: id.data,
      reason: err instanceof Error ? err.message : "unknown",
    });
    return fail("Something went wrong. Nothing was changed.");
  }
}

function refresh() {
  revalidatePath("/admin/merchants");
  revalidatePath("/dashboard/settlement");
}

export async function revealAccountAction(
  _prev: KoraActionState,
  formData: FormData
): Promise<KoraActionState> {
  return run(formData, { password: true }, async (profileId, email) => ({
    error: null,
    accountNumber: await revealAccountNumber(profileId, email),
  }));
}

export async function saveReferenceAction(
  _prev: KoraActionState,
  formData: FormData
): Promise<KoraActionState> {
  return run(formData, { password: false }, async (profileId, email) => {
    await saveKoraReference(profileId, String(formData.get("reference") ?? ""), email);
    refresh();
    return OK;
  });
}

export async function markReadyAction(
  _prev: KoraActionState,
  formData: FormData
): Promise<KoraActionState> {
  return run(formData, { password: true }, async (profileId, email) => {
    await markKoraReady(profileId, String(formData.get("expectedRef") ?? ""), email);
    refresh();
    return OK;
  });
}

export async function reportProblemAction(
  _prev: KoraActionState,
  formData: FormData
): Promise<KoraActionState> {
  return run(formData, { password: false }, async (profileId, email) => {
    await reportKoraProblem(profileId, String(formData.get("reason") ?? ""), email);
    refresh();
    return OK;
  });
}
