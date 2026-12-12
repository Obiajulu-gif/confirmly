import { createHmac, timingSafeEqual } from "crypto";

/**
 * Validates Kora's `x-korapay-signature` header.
 *
 * Unlike Monnify (HMAC-SHA512 over the raw body), Kora signs ONLY the `data`
 * object: HMAC-SHA256, hex, keyed with the secret key, over
 * `JSON.stringify(body.data)` — exactly as Kora's Node sample does.
 * https://developers.korapay.com/docs/webhooks
 */
export function verifyKoraSignature(
  rawBody: string,
  signatureHeader: string | null | undefined,
  secretKey: string
): boolean {
  if (!signatureHeader || !secretKey) return false;
  let data: unknown;
  try {
    data = (JSON.parse(rawBody) as { data?: unknown }).data;
  } catch {
    return false;
  }
  if (data === undefined) return false;
  const computed = computeKoraSignature(data, secretKey);
  const a = Buffer.from(computed, "utf8");
  const b = Buffer.from(signatureHeader.trim().toLowerCase(), "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/** Computes the signature for a `data` object — used by tests and simulators. */
export function computeKoraSignature(data: unknown, secretKey: string): string {
  return createHmac("sha256", secretKey)
    .update(JSON.stringify(data))
    .digest("hex");
}
