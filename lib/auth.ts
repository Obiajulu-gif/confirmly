import "server-only";
import { SignJWT, decodeJwt, jwtVerify } from "jose";
import { compare, hash } from "bcryptjs";
import { createHash, randomBytes } from "crypto";
import { cookies } from "next/headers";
import { prisma } from "@/lib/db";
import { env, requireEnv, appUrl } from "@/lib/env";
import { logger } from "@/lib/logger";
import {
  emailVerificationEmail,
  isEmailConfigured,
  sendEmail,
} from "@/lib/email";

export const SESSION_COOKIE = "confirmly_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

export interface SessionPayload {
  userId: string;
  email: string;
  /** Active merchant (null until business onboarding creates one). */
  merchantId: string | null;
}

function secretKey(): Uint8Array {
  const { AUTH_SECRET } = requireEnv("AUTH_SECRET");
  return new TextEncoder().encode(AUTH_SECRET);
}

export async function createSessionToken(
  payload: SessionPayload
): Promise<string> {
  return new SignJWT({ ...payload })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setIssuer("confirmly")
    .setExpirationTime(`${SESSION_TTL_SECONDS}s`)
    .sign(secretKey());
}

export async function verifySessionToken(
  token: string
): Promise<SessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, secretKey(), {
      issuer: "confirmly",
    });
    if (
      typeof payload.userId === "string" &&
      typeof payload.email === "string" &&
      (typeof payload.merchantId === "string" || payload.merchantId === null)
    ) {
      return {
        userId: payload.userId,
        email: payload.email,
        merchantId: (payload.merchantId as string | null) ?? null,
      };
    }
    return null;
  } catch {
    return null;
  }
}

/** Reads and verifies the session cookie. Returns null when signed out. */
export async function getSession(): Promise<SessionPayload | null> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  return token ? resolveSession(token) : null;
}

/**
 * The session behind a token, or null when the token is invalid, the account is
 * gone, or its sessions were ended after this one began.
 */
export async function resolveSession(token: string): Promise<SessionPayload | null> {
  const session = await verifySessionToken(token);
  if (!session) return null;
  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    select: { sessionsValidFrom: true },
  });
  if (!user) return null;
  // Tokens carry whole seconds, so compare in seconds.
  const validFrom = Math.floor((user.sessionsValidFrom?.getTime() ?? 0) / 1000);
  return (decodeJwt(token).iat ?? 0) >= validFrom ? session : null;
}

/**
 * Session with a verified merchant membership. The merchant id inside the
 * signed JWT is convenient, but sensitive paths re-verify membership in the
 * database so a stale or forged claim can never cross tenants.
 */
export async function getMerchantSession(): Promise<
  (SessionPayload & { merchantId: string }) | null
> {
  const session = await getSession();
  if (!session?.merchantId) return null;
  const membership = await prisma.merchantMembership.findUnique({
    where: {
      userId_merchantId: {
        userId: session.userId,
        merchantId: session.merchantId,
      },
    },
  });
  if (!membership) return null;
  return { ...session, merchantId: session.merchantId };
}

/** Parsed, lowercased platform-admin allowlist (from ADMIN_EMAILS). */
export function adminEmailAllowlist(): string[] {
  return (env().ADMIN_EMAILS ?? "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
}

/** True when the email is on the platform-admin allowlist. */
export function isAdminEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return adminEmailAllowlist().includes(email.trim().toLowerCase());
}

/**
 * Session for the platform admin console. Returns null unless the signed-in
 * user's email is on the ADMIN_EMAILS allowlist AND they have proved they own
 * it: sign-up accepts any address, so the address alone proves nothing. The
 * console is cross-tenant, so every admin page and action must gate on this.
 */
export async function getAdminSession(): Promise<SessionPayload | null> {
  return onlyAdmin(await getSession());
}

/** The same session if it belongs to a platform admin, otherwise null. */
export async function onlyAdmin(
  session: SessionPayload | null
): Promise<SessionPayload | null> {
  if (!session || !isAdminEmail(session.email)) return null;
  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    select: { emailVerified: true },
  });
  return user?.emailVerified ? session : null;
}

export class InvalidCredentialsError extends Error {
  constructor() {
    super("Invalid email or password");
    this.name = "InvalidCredentialsError";
  }
}

export class EmailInUseError extends Error {
  constructor() {
    super("An account with this email already exists");
    this.name = "EmailInUseError";
  }
}

const DUMMY_HASH =
  "$2b$12$C6UzMDM.H6dfI/f/IKcEeO7ZBpUXn3mJd0mE1v0T1F3T8x1M9bXcW";

/** Resolves the merchant this user acts for (first membership wins). */
async function resolveMerchantId(userId: string): Promise<string | null> {
  const membership = await prisma.merchantMembership.findFirst({
    where: { userId },
    orderBy: { createdAt: "asc" },
  });
  return membership?.merchantId ?? null;
}

export async function authenticate(
  email: string,
  password: string
): Promise<{ token: string; payload: SessionPayload }> {
  const user = await prisma.user.findUnique({
    where: { email: email.trim().toLowerCase() },
  });
  const ok = await compare(password, user?.passwordHash ?? DUMMY_HASH);
  // Google-only accounts have no password, so none may match.
  if (!ok || !user?.passwordHash) throw new InvalidCredentialsError();

  await prisma.user.update({
    where: { id: user.id },
    data: { lastLoginAt: new Date() },
  });
  const payload: SessionPayload = {
    userId: user.id,
    email: user.email,
    merchantId: await resolveMerchantId(user.id),
  };
  const token = await createSessionToken(payload);
  logger.info("user login", { userId: user.id });
  return { token, payload };
}

export async function registerUser(input: {
  name: string;
  email: string;
  password: string;
}): Promise<{ token: string; payload: SessionPayload }> {
  const email = input.email.trim().toLowerCase();
  // Nobody may claim an admin address with only a password. A new admin signs in
  // with Google first, which proves they own it.
  if (isAdminEmail(email)) throw new EmailInUseError();
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) throw new EmailInUseError();

  const user = await prisma.user.create({
    data: {
      name: input.name.trim().slice(0, 100),
      email,
      passwordHash: await hash(input.password, 12),
      lastLoginAt: new Date(),
    },
  });
  const payload: SessionPayload = {
    userId: user.id,
    email: user.email,
    merchantId: null,
  };
  const token = await createSessionToken(payload);
  logger.info("user registered", { userId: user.id });
  return { token, payload };
}

/** True when Google OAuth is configured (both id and secret present). */
export function googleAuthConfigured(): boolean {
  const e = env();
  return Boolean(e.GOOGLE_CLIENT_ID && e.GOOGLE_CLIENT_SECRET);
}

/**
 * Signs a user in via Google. Matches by googleId, then by verified email
 * (links Google to an existing password account), else creates a new account
 * with no password. Returns a session token + payload.
 *
 * If that password account never confirmed its email, someone else may have
 * made it, so its password and sessions stop working.
 */
export async function upsertGoogleUser(input: {
  googleId: string;
  email: string;
  name: string;
  image?: string | null;
}): Promise<{ token: string; payload: SessionPayload }> {
  const email = input.email.trim().toLowerCase();
  const name = input.name.trim().slice(0, 100) || email.split("@")[0]!;

  let user = await prisma.user.findFirst({
    where: { OR: [{ googleId: input.googleId }, { email }] },
  });
  if (user) {
    user = await prisma.user.update({
      where: { id: user.id },
      data: {
        googleId: input.googleId,
        ...(user.emailVerified ? {} : { passwordHash: null, sessionsValidFrom: new Date() }),
        image: input.image ?? user.image,
        // Google has verified this address.
        emailVerified: user.emailVerified ?? new Date(),
        lastLoginAt: new Date(),
      },
    });
  } else {
    user = await prisma.user.create({
      data: {
        name,
        email,
        googleId: input.googleId,
        image: input.image ?? null,
        emailVerified: new Date(),
        lastLoginAt: new Date(),
      },
    });
    logger.info("user registered via google", { userId: user.id });
  }

  const payload: SessionPayload = {
    userId: user.id,
    email: user.email,
    merchantId: await resolveMerchantId(user.id),
  };
  return { token: await createSessionToken(payload), payload };
}

const VERIFY_TTL_MS = 24 * 60 * 60_000; // 24 hours

function hashVerificationToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/**
 * Issues an email-verification link and sends it. No-op (returns false) when
 * email is not configured, so sign-up never fails for lack of a provider — the
 * account is still created, just unverified.
 */
export async function issueEmailVerification(user: {
  id: string;
  email: string;
  name: string;
}): Promise<boolean> {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + VERIFY_TTL_MS);
  await prisma.emailVerificationToken.create({
    data: {
      userId: user.id,
      tokenHash: hashVerificationToken(token),
      expiresAt,
    },
  });
  const link = `${appUrl()}/verify-email?token=${token}`;
  if (!isEmailConfigured()) {
    logger.info("email verification link issued", { verifyUrl: link });
    return false;
  }
  const mail = emailVerificationEmail({ name: user.name, link, expiresAt });
  await sendEmail({ to: user.email, ...mail });
  return true;
}

/** Consumes a verification token and marks the email verified. */
export async function verifyEmailToken(token: string): Promise<boolean> {
  if (!token || token.length < 20) return false;
  try {
    const record = await prisma.emailVerificationToken.findUnique({
      where: { tokenHash: hashVerificationToken(token) },
    });
    if (!record || record.usedAt || record.expiresAt < new Date()) return false;
    await prisma.$transaction([
      prisma.user.update({
        where: { id: record.userId },
        data: { emailVerified: new Date() },
      }),
      prisma.emailVerificationToken.update({
        where: { id: record.id },
        data: { usedAt: new Date() },
      }),
    ]);
    return true;
  } catch (err) {
    // Missing table (migration not yet deployed) or any DB error: treat as
    // an invalid link rather than a 500.
    logger.warn("verifyEmailToken failed", {
      reason: err instanceof Error ? err.message : "unknown",
    });
    return false;
  }
}

/** Re-checks the password for sensitive changes (settlement account). */
export async function reauthenticate(
  userId: string,
  password: string
): Promise<boolean> {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  return (await compare(password, user?.passwordHash ?? DUMMY_HASH)) && Boolean(user?.passwordHash);
}

export function sessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  };
}
