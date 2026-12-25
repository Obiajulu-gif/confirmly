/**
 * Pure helpers for Kora payout-account setup. Safe in client components: no
 * database, secrets or server-only imports.
 */

export type KoraSetupStatus = "WAITING" | "ADDED" | "READY" | "PROBLEM";

/** Case-sensitive on purpose: Kora's generated codes mix upper and lower case. */
export const KORA_SPLIT_REF = /^KPY-SPA-[A-Za-z0-9]{3,60}$/;

/** Profiles saved before Kora have no status yet, so they still need adding. */
export function koraSetupStatus(profile: {
  koraStatus: KoraSetupStatus | null;
}): KoraSetupStatus {
  return profile.koraStatus ?? "WAITING";
}

export const ADMIN_STATUS: Record<
  KoraSetupStatus,
  { label: string; tone: "warning" | "info" | "success" | "danger" }
> = {
  WAITING: { label: "Waiting for setup", tone: "warning" },
  ADDED: { label: "Added, needs test", tone: "info" },
  READY: { label: "Ready", tone: "success" },
  PROBLEM: { label: "Problem", tone: "danger" },
};

/** Merchants don't need to know about the two in-between steps. */
export const MERCHANT_STATUS: Record<
  KoraSetupStatus,
  { label: string; tone: "warning" | "success" | "danger" }
> = {
  WAITING: { label: "Being set up", tone: "warning" },
  ADDED: { label: "Being set up", tone: "warning" },
  READY: { label: "Ready", tone: "success" },
  PROBLEM: { label: "Problem", tone: "danger" },
};

const NOISE = new Set(["ltd", "limited", "nig", "nigeria", "enterprise", "enterprises", "ventures", "and", "the", "store", "stores", "shop"]);

function words(value: string): string[] {
  return value
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 2 && !NOISE.has(w));
}

/**
 * True when the bank's account name shares no meaningful word with the store or
 * owner name. A prompt to check, never a block: many small shops are paid into
 * a personal account.
 */
export function accountNameLooksDifferent(
  accountName: string,
  knownNames: Array<string | null | undefined>
): boolean {
  const known = new Set(knownNames.flatMap((n) => words(n ?? "")));
  return !words(accountName).some((w) => known.has(w));
}
