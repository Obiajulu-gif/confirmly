import "server-only";
import { KoraError, koraRequest } from "@/lib/kora/client";

/**
 * Kora identity checks. Kora must switch this on for the account first; until
 * then live calls answer 403. Kora charges our balance for each check.
 * Docs: https://developers.korapay.com/docs/nigeria-bvn and /nigeria-nin
 */
export type IdentityType = "BVN" | "NIN";

export type IdentityResult =
  | { kind: "match"; reference: string | null }
  | { kind: "no_match"; reference: string | null }
  | { kind: "unavailable"; reason: string };

interface Match {
  match?: boolean;
}
interface IdentityData {
  reference?: string;
  validation?: { first_name?: Match; last_name?: Match; date_of_birth?: Match };
}

/** Only a full match on name and date of birth passes. */
export function readIdentity(data: IdentityData | null | undefined): IdentityResult {
  const v = data?.validation;
  const reference = data?.reference ?? null;
  const matched =
    v?.first_name?.match === true &&
    v?.last_name?.match === true &&
    v?.date_of_birth?.match === true;
  return { kind: matched ? "match" : "no_match", reference };
}

export async function checkIdentity(input: {
  type: IdentityType;
  number: string;
  firstName: string;
  lastName: string;
  /** YYYY-MM-DD */
  dateOfBirth: string;
}): Promise<IdentityResult> {
  try {
    const res = await koraRequest<IdentityData>(
      `/identities/ng/${input.type === "BVN" ? "bvn" : "nin"}`,
      {
        method: "POST",
        body: {
          id: input.number,
          verification_consent: true,
          validation: {
            first_name: input.firstName,
            last_name: input.lastName,
            date_of_birth: input.dateOfBirth,
          },
        },
      }
    );
    return readIdentity(res.data);
  } catch (err) {
    if (!(err instanceof KoraError)) throw err;
    // "BVN not found" is an answer. Anything else (no access, low balance,
    // an outage) must not count against the merchant.
    if (/\b(bvn|nin|identity|id)\b.*(not found|invalid|does not exist)/i.test(err.message) && err.status !== 422) {
      return { kind: "no_match", reference: null };
    }
    return { kind: "unavailable", reason: `${err.status}: ${err.message}` };
  }
}
