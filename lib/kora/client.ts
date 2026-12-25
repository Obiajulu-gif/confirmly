import "server-only";
import { requireEnv } from "@/lib/env";
import { koraFetch } from "@/lib/kora/proxy";
import { koboToNairaAmount } from "@/lib/money";
import type {
  CheckoutRequest,
  CreatedPayment,
  VerifiedTransaction,
} from "@/lib/payments/types";

/**
 * Kora (Korapay) API client. Server-side only.
 *
 * - One host for test and live (`KORA_BASE_URL`); the key decides the mode.
 * - Secret key → pay-ins, payouts, verification, balances.
 * - Public key → "Miscellaneous" endpoints (bank list).
 * - Amounts sent to and read from Kora are NAIRA. We convert at this edge.
 *
 * Docs: https://developers.korapay.com/docs/checkout-redirect and the API
 * reference at https://docs.korapay.com.
 */

const API_PREFIX = "/merchant/api/v1";
const TIMEOUT_MS = 20_000;

export class KoraError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string
  ) {
    super(message);
    this.name = "KoraError";
  }
}

interface KoraEnvelope<T> {
  status: boolean | string;
  message?: string;
  code?: string;
  data: T;
}

export async function koraRequest<T>(
  path: string,
  options: {
    method?: "GET" | "POST";
    body?: unknown;
    key?: "secret" | "public";
  } = {}
): Promise<KoraEnvelope<T>> {
  const keyName = options.key === "public" ? "KORA_PUBLIC_KEY" : "KORA_SECRET_KEY";
  const e = requireEnv(keyName);
  const token = e[keyName];
  const url = `${e.KORA_BASE_URL.replace(/\/+$/, "")}${API_PREFIX}${path}`;

  let res: Awaited<ReturnType<typeof koraFetch>>;
  try {
    res = await koraFetch(url, {
      method: options.method ?? "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    throw new KoraError(
      err instanceof Error ? `Kora request failed: ${err.message}` : "Kora request failed",
      0
    );
  }

  let json: KoraEnvelope<T> | null = null;
  try {
    json = (await res.json()) as KoraEnvelope<T>;
  } catch {
    // fall through — handled below
  }
  const ok = res.ok && json !== null && (json.status === true || json.status === "true");
  if (!ok) {
    throw new KoraError(
      withFieldErrors(json?.message ?? `Kora responded with HTTP ${res.status}`, json?.data),
      res.status,
      json?.code
    );
  }
  return json as KoraEnvelope<T>;
}

/**
 * Kora validation errors carry per-field messages in `data`, e.g.
 * `{"customer.email":{"message":"customer.email must be a valid email"}}`.
 * Field messages describe our request, never secrets, so they are safe to log.
 */
function withFieldErrors(message: string, data: unknown): string {
  if (!data || typeof data !== "object" || Array.isArray(data)) return message;
  const details = Object.values(data as Record<string, unknown>)
    .map((v) =>
      v && typeof v === "object" && "message" in v ? String((v as { message: unknown }).message) : null
    )
    .filter((v): v is string => Boolean(v));
  return details.length ? `${message} (${details.join("; ")})` : message;
}

/** A valid email for customers who never gave one (Kora requires it). */
export function fallbackCustomerEmail(waId: string, domain: string | undefined): string {
  const clean = domain?.trim().replace(/^@/, "").toLowerCase();
  if (!clean || !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(clean) || clean.endsWith(".local")) {
    throw new KoraError(
      "Set PAYMENT_FALLBACK_EMAIL_DOMAIN (or EMAIL_FROM) to a real domain: Kora rejects customers without a valid email.",
      0
    );
  }
  return `${waId.replace(/\D/g, "") || "customer"}@${clean}`;
}

// --- Checkout ----------------------------------------------------------------

interface InitializeChargeData {
  reference?: string;
  checkout_url?: string;
}

/** Kora's code when split payments are not switched on for our account. */
export const KORA_SPLIT_NOT_ENABLED = "AA020";

/** One merchant's fixed share of a charge. */
export interface KoraSplit {
  /** The merchant's bank account in Kora, e.g. KPY-SPA-12345. */
  accountRef: string;
  shareKobo: number;
}

/**
 * Kora's `split_configuration`. A flat split, because percentage splits may
 * send recipients at most 70%. `value` must be a string.
 */
export function buildKoraSplit(split: KoraSplit, chargeKobo: number) {
  if (split.shareKobo <= 0 || split.shareKobo >= chargeKobo) {
    throw new KoraError("The merchant's share must be less than the amount charged.", 0);
  }
  return {
    split_type: "flat",
    split_accounts: [
      {
        value: String(koboToNairaAmount(split.shareKobo)),
        split_account_reference: split.accountRef,
      },
    ],
  };
}

/**
 * Creates a hosted checkout (Checkout Redirect). With `split`, Kora pays the
 * merchant's share to their bank and the rest stays in the Confirmly Kora
 * balance; without it, everything settles to that balance.
 */
export async function initializeCharge(
  input: CheckoutRequest & { notificationUrl: string; split?: KoraSplit }
): Promise<CreatedPayment> {
  const amount = koboToNairaAmount(input.amountKobo);
  const res = await koraRequest<InitializeChargeData>("/charges/initialize", {
    method: "POST",
    body: {
      amount,
      currency: "NGN",
      reference: input.invoiceReference,
      narration: input.description.slice(0, 200),
      customer: {
        name: input.customerName.slice(0, 100),
        email: input.customerEmail,
      },
      notification_url: input.notificationUrl,
      redirect_url: input.redirectUrl,
      channels: ["bank_transfer", "card"],
      default_channel: "bank_transfer",
      // The customer pays Kora's collection fee on top of the order total.
      // Explicit: defaults differ between Kora endpoints.
      merchant_bears_cost: false,
      ...(input.split
        ? { split_configuration: buildKoraSplit(input.split, input.amountKobo) }
        : {}),
    },
  });
  return {
    mode: "checkout",
    checkoutUrl: res.data?.checkout_url ?? null,
    transactionReference: null,
    virtualAccount: null,
    sanitizedResponse: {
      mode: "checkout",
      provider: "KORA",
      reference: res.data?.reference,
      hasCheckoutUrl: Boolean(res.data?.checkout_url),
    },
  };
}

// --- Verification --------------------------------------------------------------

export interface KoraChargeData {
  reference?: string;
  status?: string;
  amount?: string | number;
  amount_paid?: string | number;
  amount_expected?: string | number;
  amount_accepted?: string | number;
  fee?: string | number;
  currency?: string;
  payment_method?: string;
  payment_reference?: string;
  transaction_status?: string;
  created_at?: string;
  transaction_date?: string;
  /** Kora signals the channel by which of these objects is present. */
  card?: Record<string, unknown> | null;
  payer_bank_account?: Record<string, unknown> | null;
  mobile_money?: Record<string, unknown> | null;
}

/** "card" | "bank_transfer" | "mobile_money" | null */
export function koraPaymentMethod(data: KoraChargeData): string | null {
  if (data.payment_method) return data.payment_method;
  if (data.card) return "card";
  if (data.payer_bank_account) return "bank_transfer";
  if (data.mobile_money) return "mobile_money";
  return null;
}

/**
 * Normalises a Kora charge into the shared vocabulary.
 * Kora statuses: success, pending, processing, expired, failed.
 *
 * The customer pays Kora's fee on top (merchant_bears_cost: false), and
 * amount_paid INCLUDES it: a 5,500 order comes back as amount_paid 5576.86
 * with fee 76.86. amountPaidNaira is therefore net of the fee, so the payment
 * service can compare it with the order total to detect under/overpayment.
 */
export function mapKoraCharge(data: KoraChargeData): VerifiedTransaction {
  const raw = (data.status ?? "").toLowerCase();
  const paymentStatus =
    raw === "success"
      ? "PAID"
      : raw === "failed"
        ? "FAILED"
        : raw === "expired"
          ? "EXPIRED"
          : raw === "reversed" || raw === "refunded"
            ? "REVERSED"
            : raw === "pending" || raw === "processing"
              ? "PENDING"
              : "UNKNOWN";

  const gross = Number(data.amount_paid ?? 0);
  const fee = Number(data.fee ?? 0);
  // Subtract in kobo: naira decimals are not exact in floating point.
  const netKobo =
    Math.round((Number.isFinite(gross) ? gross : 0) * 100) -
    Math.round((Number.isFinite(fee) ? fee : 0) * 100);
  const total = Number(data.amount_expected ?? data.amount ?? 0);
  return {
    paymentStatus,
    amountPaidNaira: Math.max(0, netKobo) / 100,
    totalPayableNaira: Number.isFinite(total) ? total : 0,
    currencyCode: data.currency ?? null,
    paymentMethod: koraPaymentMethod(data),
    // Kora identifies a charge by OUR reference; there is no separate
    // provider transaction id to store.
    transactionReference: null,
    paymentReference: data.payment_reference ?? null,
    paidOn: data.transaction_date ?? null,
    sanitizedResponse: {
      provider: "KORA",
      reference: data.reference,
      status: data.status,
      transactionStatus: data.transaction_status,
      amount: data.amount,
      amountPaid: data.amount_paid,
      amountExpected: data.amount_expected,
      amountAccepted: data.amount_accepted,
      fee: data.fee,
      currency: data.currency,
      paymentMethod: koraPaymentMethod(data),
    },
  };
}

/** Verifies a charge directly with Kora by our reference. */
export async function verifyCharge(reference: string): Promise<VerifiedTransaction> {
  const res = await koraRequest<KoraChargeData>(
    `/charges/${encodeURIComponent(reference)}`
  );
  return mapKoraCharge(res.data ?? {});
}

/** Connectivity + secret-key probe for the health/integrations pages. */
export async function koraHealthCheck(): Promise<boolean> {
  try {
    await koraRequest("/balances");
    return true;
  } catch {
    return false;
  }
}
