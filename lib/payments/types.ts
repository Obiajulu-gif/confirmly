/**
 * Provider-neutral payment types. Every gateway (Monnify, Kora) normalises
 * its responses into these shapes so `lib/payments/service.ts` never needs to
 * know which provider it is talking to.
 *
 * Amounts from providers are NAIRA (major units); they are converted to kobo
 * exactly once, in the payment service, via `nairaAmountToKobo`.
 */

export type GatewayId = "MONNIFY" | "KORA";

/** True for real gateways whose payments can be verified (i.e. not DEMO). */
export function isGateway(provider: string | null | undefined): provider is GatewayId {
  return provider === "MONNIFY" || provider === "KORA";
}

/** Provider name for the payment screen, the only place we name one. */
export function gatewayName(provider: string | null | undefined): string {
  return provider === "KORA" ? "Kora" : "our payment provider";
}

/**
 * Whether the provider adds its fee on top of the order total at checkout, so
 * the customer must be told before paying.
 */
export function customerPaysFee(provider: string | null | undefined): boolean {
  return provider === "KORA";
}

/** What the payment service asks a gateway to create. */
export interface CheckoutRequest {
  /** Our unique reference for this attempt (Payment.invoiceReference). */
  invoiceReference: string;
  amountKobo: number;
  customerName: string;
  customerEmail: string;
  description: string;
  redirectUrl: string;
}

export interface CreatedPayment {
  mode: "invoice" | "transaction" | "checkout";
  checkoutUrl: string | null;
  transactionReference: string | null;
  virtualAccount: {
    accountNumber?: string;
    accountName?: string;
    bankName?: string;
    expiresOn?: string;
  } | null;
  sanitizedResponse: Record<string, unknown>;
}

/**
 * A transaction as confirmed server-to-server with the provider.
 * `paymentStatus` uses the normalised vocabulary understood by
 * `mapProviderStatus`: PAID, PENDING, FAILED, EXPIRED, REVERSED,
 * PARTIALLY_PAID, OVERPAID, CANCELLED.
 */
export interface VerifiedTransaction {
  paymentStatus: string;
  amountPaidNaira: number;
  totalPayableNaira: number;
  currencyCode: string | null;
  paymentMethod: string | null;
  transactionReference: string | null;
  paymentReference: string | null;
  paidOn: string | null;
  sanitizedResponse: Record<string, unknown>;
}

/** A Nigerian bank as offered in the settlement-account picker. */
export interface Bank {
  name: string;
  code: string;
}

export type AccountValidationResult =
  | { status: "VALIDATED"; accountName: string }
  | { status: "INVALID_ACCOUNT"; message: string }
  | { status: "FEATURE_UNAVAILABLE"; message: string }
  | { status: "PROVIDER_ERROR"; message: string };
