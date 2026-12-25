"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getAdminSession, reauthenticate } from "@/lib/auth";
import { logger } from "@/lib/logger";
import { nairaAmountToKobo } from "@/lib/money";
import {
  checkRefund,
  checkWithdrawal,
  refundOrder,
  rejectWithdrawal,
  sendWithdrawal,
  TransferError,
} from "@/lib/payments/kora-transfers";
import { sharedRateLimit } from "@/lib/shared-rate-limit";

/**
 * Every action re-checks the platform admin. The two that move money also ask
 * for the admin's password.
 */

export interface TransferState {
  error: string | null;
  ok: boolean;
}

const fail = (error: string): TransferState => ({ error, ok: false });
const id = z.string().min(1).max(64);

async function run(
  formData: FormData,
  { password }: { password: boolean },
  work: (adminEmail: string) => Promise<void>
): Promise<TransferState> {
  const admin = await getAdminSession();
  if (!admin) return fail("Your admin session has expired. Sign in again.");
  if (password) {
    const limited = await sharedRateLimit(`kora-transfer:${admin.userId}`, {
      limit: 20,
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
    await work(admin.email);
    return { error: null, ok: true };
  } catch (err) {
    if (err instanceof TransferError) return fail(err.message);
    logger.error("kora transfer action failed", {
      reason: err instanceof Error ? err.message : "unknown",
    });
    return fail("Something went wrong. Refresh the page to see where this stands.");
  } finally {
    revalidatePath("/admin/payouts");
    revalidatePath("/dashboard/withdrawals");
  }
}

export async function sendWithdrawalAction(
  _prev: TransferState,
  formData: FormData
): Promise<TransferState> {
  return run(formData, { password: true }, (email) =>
    sendWithdrawal(id.parse(formData.get("id")), email)
  );
}

export async function rejectWithdrawalAction(
  _prev: TransferState,
  formData: FormData
): Promise<TransferState> {
  return run(formData, { password: false }, () =>
    rejectWithdrawal(id.parse(formData.get("id")), String(formData.get("reason") ?? ""))
  );
}

export async function checkTransferAction(
  _prev: TransferState,
  formData: FormData
): Promise<TransferState> {
  return run(formData, { password: false }, () =>
    formData.get("kind") === "refund"
      ? checkRefund(id.parse(formData.get("id")))
      : checkWithdrawal(id.parse(formData.get("id")))
  );
}

export async function refundAction(
  _prev: TransferState,
  formData: FormData
): Promise<TransferState> {
  const amount = z.coerce.number().positive().max(100_000_000).safeParse(formData.get("amountNaira"));
  if (!amount.success) return fail("Enter a valid amount.");
  return run(formData, { password: true }, (adminEmail) =>
    refundOrder({
      orderReference: String(formData.get("orderReference") ?? ""),
      amountKobo: nairaAmountToKobo(amount.data),
      reason: String(formData.get("reason") ?? ""),
      adminEmail,
    })
  );
}
