import "server-only";
import type {
  AccountValidationResult,
  Bank,
  VerifiedTransaction,
} from "@/lib/payments/types";

/**
 * The one door between the app and Kora, our payment provider. Kora modules are
 * imported lazily so pages that never take payments don't load them.
 */

/** Verifies an existing payment directly with Kora. */
export async function verifyWithGateway(payment: {
  provider: string;
  invoiceReference: string;
}): Promise<VerifiedTransaction> {
  if (payment.provider === "KORA") {
    const { verifyCharge } = await import("@/lib/kora/client");
    return verifyCharge(payment.invoiceReference);
  }
  // Test-mode sales from the previous provider can no longer be looked up.
  throw new Error(`payments from provider ${payment.provider} cannot be verified`);
}

/** Bank list for the settlement-account picker. */
export async function getSettlementBanks(): Promise<Bank[]> {
  const { getKoraBanks } = await import("@/lib/kora/banks");
  return getKoraBanks();
}

/** Account-name enquiry. */
export async function validateSettlementAccount(
  accountNumber: string,
  bankCode: string
): Promise<AccountValidationResult> {
  const { resolveKoraAccount } = await import("@/lib/kora/banks");
  return resolveKoraAccount(accountNumber, bankCode);
}
