import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { env } from "@/lib/env";
import { appUrl } from "@/lib/env";
import { googleAuthConfigured } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const STATE_COOKIE = "g_oauth_state";
const NEXT_COOKIE = "g_oauth_next";

/** Starts the Google OAuth flow: set a CSRF state cookie, redirect to Google. */
export async function GET(request: NextRequest) {
  if (!googleAuthConfigured()) {
    return new NextResponse("Google sign-in is not configured", { status: 503 });
  }
  const clientId = env().GOOGLE_CLIENT_ID!;
  const state = randomBytes(16).toString("hex");
  const nextParam = request.nextUrl.searchParams.get("next") ?? "/dashboard";
  const next = nextParam.startsWith("/") ? nextParam : "/dashboard";

  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", `${appUrl()}/api/auth/google/callback`);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "openid email profile");
  url.searchParams.set("state", state);
  url.searchParams.set("prompt", "select_account");

  const res = NextResponse.redirect(url.toString());
  const secure = process.env.NODE_ENV === "production";
  const opts = {
    httpOnly: true,
    sameSite: "lax" as const,
    secure,
    path: "/",
    maxAge: 600,
  };
  res.cookies.set(STATE_COOKIE, state, opts);
  res.cookies.set(NEXT_COOKIE, next, opts);
  return res;
}
