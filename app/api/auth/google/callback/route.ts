import { NextRequest, NextResponse } from "next/server";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { env } from "@/lib/env";
import { appUrl } from "@/lib/env";
import { logger } from "@/lib/logger";
import {
  googleAuthConfigured,
  isAdminEmail,
  upsertGoogleUser,
  SESSION_COOKIE,
  sessionCookieOptions,
} from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const STATE_COOKIE = "g_oauth_state";
const NEXT_COOKIE = "g_oauth_next";
const GOOGLE_JWKS = createRemoteJWKSet(
  new URL("https://www.googleapis.com/oauth2/v3/certs")
);

/** Google OAuth callback: validate, exchange code, sign the user in. */
export async function GET(request: NextRequest) {
  const origin = appUrl();
  const fail = (reason: string) => {
    logger.warn("google oauth callback failed", { reason });
    return NextResponse.redirect(`${origin}/login?error=google`);
  };

  if (!googleAuthConfigured()) return fail("not configured");

  const params = request.nextUrl.searchParams;
  const code = params.get("code");
  const state = params.get("state");
  const cookieState = request.cookies.get(STATE_COOKIE)?.value;
  const next = request.cookies.get(NEXT_COOKIE)?.value ?? "/dashboard";

  if (!code || !state || !cookieState || state !== cookieState) {
    return fail("bad state or code");
  }

  // Exchange the authorization code for tokens.
  let idToken: string;
  try {
    const body = new URLSearchParams({
      code,
      client_id: env().GOOGLE_CLIENT_ID!,
      client_secret: env().GOOGLE_CLIENT_SECRET!,
      redirect_uri: `${origin}/api/auth/google/callback`,
      grant_type: "authorization_code",
    });
    const res = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
      signal: AbortSignal.timeout(10_000),
    });
    const data = (await res.json().catch(() => ({}))) as { id_token?: string };
    if (!res.ok || !data.id_token) return fail(`token exchange ${res.status}`);
    idToken = data.id_token;
  } catch (err) {
    return fail(err instanceof Error ? err.message : "token exchange error");
  }

  // Verify the id_token signature + claims against Google's JWKS.
  let email: string, name: string, sub: string, picture: string | undefined;
  try {
    const { payload } = await jwtVerify(idToken, GOOGLE_JWKS, {
      issuer: ["https://accounts.google.com", "accounts.google.com"],
      audience: env().GOOGLE_CLIENT_ID!,
    });
    if (payload.email_verified === false) return fail("email not verified");
    email = String(payload.email ?? "");
    sub = String(payload.sub ?? "");
    name = String(payload.name ?? "");
    picture = typeof payload.picture === "string" ? payload.picture : undefined;
    if (!email || !sub) return fail("missing email/sub");
  } catch (err) {
    return fail(err instanceof Error ? err.message : "id_token verify error");
  }

  const { token, payload } = await upsertGoogleUser({
    googleId: sub,
    email,
    name,
    image: picture,
  });

  const target =
    payload.merchantId !== null
      ? next.startsWith("/dashboard") || next === "/"
        ? next
        : "/dashboard"
      : isAdminEmail(email)
        ? "/admin"
        : "/onboarding";

  const res = NextResponse.redirect(`${origin}${target}`);
  res.cookies.set(SESSION_COOKIE, token, sessionCookieOptions());
  res.cookies.delete(STATE_COOKIE);
  res.cookies.delete(NEXT_COOKIE);
  return res;
}
