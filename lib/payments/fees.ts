/**
 * Fees on Kora payments. Safe in client components.
 *
 * The customer pays Confirmly's service fee on top of the order total, and Kora
 * then adds its own collection fee on top of both. The merchant pays Kora's
 * payout fee when their money is sent to their bank.
 */
export const PLATFORM_FEE_PERCENT = 1;

/** Taken from each withdrawal: Kora's NG payout fee. */
export const PAYOUT_FEE_KOBO = 10_000;
/** Kora's limits for one NGN payout. */
export const MIN_PAYOUT_KOBO = 100_000;
export const MAX_PAYOUT_KOBO = 1_000_000_000;
/** Withdrawals above any of these wait for an admin. Amounts include our fee. */
export const AUTO_PAYOUT_DAILY_KOBO = 30_000_000; // ₦300,000 per business in 24 hours
export const AUTO_PAYOUT_TOTAL_DAILY_KOBO = 100_000_000; // ₦1,000,000 for everyone in 24 hours
/** Kora's smallest NGN refund. */
export const MIN_REFUND_KOBO = 10_000;

/** Service fee in kobo, rounded to the nearest kobo. Never zero on a real order. */
export function platformFeeKobo(orderTotalKobo: number): number {
  if (!Number.isInteger(orderTotalKobo) || orderTotalKobo <= 0) {
    throw new Error("order total must be a positive whole number of kobo");
  }
  // Kora needs a split to be smaller than the charge, so keep at least 1 kobo.
  return Math.max(1, Math.round((orderTotalKobo * PLATFORM_FEE_PERCENT) / 100));
}
