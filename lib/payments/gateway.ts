import "server-only";
import { env } from "@/lib/env";
import type {
  AccountValidationResult,
  Bank,
  GatewayId,
  VerifiedTransaction,
} from "@/lib/payments/types";

/**
 * The single switch between payment providers.
 *
 * - NEW checkouts and merchant bank checks use `PAYMENT_PROVIDER`.
 * - An EXISTING payment is always verified with the provider that created it
 *   (`Payment.provider`), so in-flight Monnify payments keep working after
 *   the switch to Kora.
 *
 * Provider modules are imported lazily so a deployment that only configures
 * one provider never touches the other's code paths.
 */

export function activeGateway(): GatewayId {
  return env().PAYMENT_PROVIDER;
}

/** Verifies an existing payment with the provider that created it. */
export async function verifyWithGateway(payment: {
  provider: string;
  transactionReference: string | null;
  invoiceReference: string;
}): Promise<VerifiedTransaction> {
  if (payment.provider === "KORA") {
    const { verifyCharge } = await import("@/lib/kora/client");
    return verifyCharge(payment.invoiceReference);
  }
  if (payment.provider === "MONNIFY") {
    const { verifyTransaction, queryTransactionByPaymentReference } = await import(
      "@/lib/monnify/client"
    );
    return payment.transactionReference
      ? verifyTransaction(payment.transactionReference)
      : queryTransactionByPaymentReference(payment.invoiceReference);
  }
  throw new Error(`payments from provider ${payment.provider} cannot be verified`);
}

/** Bank list for the settlement-account picker (active provider's codes). */
export async function getSettlementBanks(): Promise<Bank[]> {
  if (activeGateway() === "KORA") {
    const { getKoraBanks } = await import("@/lib/kora/banks");
    return getKoraBanks();
  }
  const { getBanks } = await import("@/lib/monnify/banks");
  return getBanks();
}

/** Account-name enquiry with the active provider. */
export async function validateSettlementAccount(
  accountNumber: string,
  bankCode: string
): Promise<AccountValidationResult> {
  if (activeGateway() === "KORA") {
    const { resolveKoraAccount } = await import("@/lib/kora/banks");
    return resolveKoraAccount(accountNumber, bankCode);
  }
  const { validateBankAccount } = await import("@/lib/monnify/account-validation");
  return validateBankAccount(accountNumber, bankCode);
}
