import "server-only";
import { KoraError, koraRequest } from "@/lib/kora/client";
import { koboToNairaAmount, nairaAmountToKobo } from "@/lib/money";

/**
 * Money leaving the Confirmly Kora balance: payouts to merchants and refunds to
 * customers. https://developers.korapay.com/docs/payout-via-api
 *
 * Kora warns that a failed REQUEST is not a failed PAYOUT: after a timeout or
 * a 5xx the money may still move. So every send returns "rejected" only when
 * Kora clearly refused it AND has no record of our reference. Anything unclear
 * is "unknown" and must be checked again, never assumed to have failed.
 */

export type TransferOutcome =
  | {
      kind: "found";
      status: "success" | "failed" | "processing";
      amountKobo: number;
      feeKobo: number | null;
      currency: string | null;
      message: string | null;
    }
  | { kind: "rejected"; message: string }
  | { kind: "unknown"; message: string };

interface TransferData {
  status?: string;
  amount?: string | number;
  fee?: string | number | null;
  currency?: string;
  message?: string;
}

function toFound(data: TransferData): TransferOutcome {
  const raw = (data.status ?? "").toLowerCase();
  return {
    kind: "found",
    status: raw === "success" || raw === "failed" ? raw : "processing",
    amountKobo: nairaAmountToKobo(data.amount ?? 0),
    feeKobo: data.fee === undefined || data.fee === null ? null : nairaAmountToKobo(data.fee),
    currency: data.currency ?? null,
    message: data.message ?? null,
  };
}

/** Looks a transfer up by OUR reference. `null` = Kora has no record of it. */
async function lookUp(path: string): Promise<TransferOutcome | null> {
  try {
    return toFound((await koraRequest<TransferData>(path)).data ?? {});
  } catch (err) {
    if (err instanceof KoraError && err.status === 404 && err.code === "AA026") return null;
    return { kind: "unknown", message: err instanceof Error ? err.message : "Kora request failed" };
  }
}

export const findPayout = (reference: string) =>
  lookUp(`/transactions/${encodeURIComponent(reference)}`);
export const findRefund = (reference: string) =>
  lookUp(`/refunds/${encodeURIComponent(reference)}`);

/** A clear "no" from Kora. A repeated reference isn't one: that money may have moved. */
function isClearRefusal(err: unknown): err is KoraError {
  return (
    err instanceof KoraError &&
    err.status >= 400 &&
    err.status < 500 &&
    err.status !== 408 &&
    !/duplicate transaction reference|already exists/i.test(err.message)
  );
}

async function send(
  request: () => Promise<unknown>,
  find: () => Promise<TransferOutcome | null>
): Promise<TransferOutcome> {
  let failure: unknown;
  try {
    await request();
  } catch (err) {
    failure = err;
  }
  const found = await find();
  if (found?.kind === "found") return found;
  const message = failure instanceof Error ? failure.message : "Waiting for the payment provider to confirm";
  // `found === null`: Kora answered and has no such reference.
  if (found === null && isClearRefusal(failure)) return { kind: "rejected", message };
  return { kind: "unknown", message };
}

/**
 * Payout webhooks go to the payout URL set in Kora's dashboard: the docs list a
 * `notification_url` field here, but the API refuses it.
 */
export function sendPayout(input: {
  reference: string;
  amountKobo: number;
  bankCode: string;
  accountNumber: string;
  accountName: string;
  email: string;
}): Promise<TransferOutcome> {
  return send(
    () =>
      koraRequest("/transactions/disburse", {
        method: "POST",
        body: {
          reference: input.reference,
          destination: {
            type: "bank_account",
            amount: koboToNairaAmount(input.amountKobo),
            currency: "NGN",
            narration: `Confirmly payout ${input.reference}`,
            bank_account: { bank: input.bankCode, account: input.accountNumber },
            customer: { name: input.accountName.slice(0, 100), email: input.email },
          },
        },
      }),
    () => findPayout(input.reference)
  );
}

export function sendRefund(input: {
  reference: string;
  /** The reference we gave Kora for the original charge. */
  paymentReference: string;
  amountKobo: number;
  reason: string;
  notificationUrl: string;
}): Promise<TransferOutcome> {
  return send(
    () =>
      koraRequest("/refunds/initiate", {
        method: "POST",
        body: {
          reference: input.reference,
          payment_reference: input.paymentReference,
          amount: koboToNairaAmount(input.amountKobo),
          reason: input.reason.slice(0, 200),
          webhook_url: input.notificationUrl,
        },
      }),
    () => findRefund(input.reference)
  );
}

/** Confirmly's naira balance at Kora. */
export async function koraNairaBalance(): Promise<{
  availableKobo: number;
  pendingKobo: number;
}> {
  const res = await koraRequest<
    Record<string, { available_balance?: number; pending_balance?: number }>
  >("/balances");
  return {
    availableKobo: nairaAmountToKobo(res.data?.NGN?.available_balance ?? 0),
    pendingKobo: nairaAmountToKobo(res.data?.NGN?.pending_balance ?? 0),
  };
}
