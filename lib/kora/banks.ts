import "server-only";
import { z } from "zod";
import { logger } from "@/lib/logger";
import { KoraError, koraRequest } from "@/lib/kora/client";
import type { AccountValidationResult, Bank } from "@/lib/payments/types";

/**
 * Nigerian bank list and account-name resolution via Kora. The resolved name
 * always comes from Kora — merchants never free-type it.
 */

let cachedBanks: { banks: Bank[]; expiresAt: number } | null = null;

/** Nigerian bank list (public-key endpoint, cached for an hour). */
export async function getKoraBanks(): Promise<Bank[]> {
  if (cachedBanks && Date.now() < cachedBanks.expiresAt) {
    return cachedBanks.banks;
  }
  const res = await koraRequest<Array<{ name?: string; code?: string }>>(
    "/misc/banks?countryCode=NG",
    { key: "public" }
  );
  const banks = (res.data ?? [])
    .filter((b): b is { name: string; code: string } => Boolean(b.name && b.code))
    .map((b) => ({ name: b.name.trim(), code: b.code }))
    .sort((a, b) => a.name.localeCompare(b.name));
  cachedBanks = { banks, expiresAt: Date.now() + 60 * 60_000 };
  return banks;
}

const inputSchema = z.object({
  accountNumber: z.string().regex(/^\d{10}$/, "account number must be 10 digits"),
  bankCode: z.string().regex(/^\d{3,6}$/, "invalid bank code"),
});

/** Resolves the account holder's name for a bank + account number. */
export async function resolveKoraAccount(
  accountNumberRaw: string,
  bankCodeRaw: string
): Promise<AccountValidationResult> {
  const parsed = inputSchema.safeParse({
    accountNumber: accountNumberRaw.replace(/\D/g, ""),
    bankCode: bankCodeRaw.trim(),
  });
  if (!parsed.success) {
    return {
      status: "INVALID_ACCOUNT",
      message: parsed.error.issues[0]?.message ?? "invalid input",
    };
  }
  const { accountNumber, bankCode } = parsed.data;
  try {
    const res = await koraRequest<{ account_name?: string }>("/misc/banks/resolve", {
      method: "POST",
      body: { bank: bankCode, account: accountNumber, currency: "NGN" },
    });
    const accountName = res.data?.account_name?.trim();
    if (accountName) return { status: "VALIDATED", accountName };
    return {
      status: "INVALID_ACCOUNT",
      message: "The bank returned no account name for these details.",
    };
  } catch (err) {
    if (err instanceof KoraError) {
      // AA027 = "Invalid account." / 400 = validation error.
      if (err.code === "AA027" || err.status === 400 || /invalid/i.test(err.message)) {
        return {
          status: "INVALID_ACCOUNT",
          message: "The account could not be resolved. Check the number and bank.",
        };
      }
      if (err.status === 401 || err.status === 403) {
        logger.warn("kora account resolution not permitted", { status: err.status });
        return {
          status: "FEATURE_UNAVAILABLE",
          message: "Account validation is not enabled on this Kora account yet.",
        };
      }
      return { status: "PROVIDER_ERROR", message: err.message };
    }
    throw err;
  }
}
