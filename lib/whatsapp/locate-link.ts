import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { appUrl, env } from "@/lib/env";

/**
 * Signed link from the order form to /locate, where the customer shares the
 * phone's location. It names the form session without exposing the form's own
 * bearer token.
 */

function sign(sessionId: string, secret: string): string {
  return createHmac("sha256", secret).update(`locate:${sessionId}`).digest("base64url").slice(0, 32);
}

/** Null when no signing secret is configured, so the form hides the link. */
export function locationLink(sessionId: string): string | null {
  const secret = env().RECEIPT_TOKEN_SECRET;
  if (!secret) return null;
  return `${appUrl().replace(/\/$/, "")}/locate/${sessionId}.${sign(sessionId, secret)}`;
}

/** The session id in a link token, or null when the signature is wrong. */
export function readLocationToken(token: string): string | null {
  const secret = env().RECEIPT_TOKEN_SECRET;
  const [sessionId, signature, extra] = token.split(".");
  if (!secret || !sessionId || !signature || extra !== undefined) return null;
  const expected = Buffer.from(sign(sessionId, secret));
  const given = Buffer.from(signature);
  return given.length === expected.length && timingSafeEqual(given, expected) ? sessionId : null;
}
