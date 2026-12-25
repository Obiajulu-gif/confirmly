import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as auth from "@/lib/auth";
import { prisma } from "@/lib/db";
import { resetEnvCache } from "@/lib/env";
import { sharedRateLimit } from "@/lib/shared-rate-limit";

const tag = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const adminEmail = `boss-${tag}@example.com`;
const password = "correct-horse-battery";
const previousAdmins = process.env.ADMIN_EMAILS;

beforeAll(() => {
  process.env.ADMIN_EMAILS = adminEmail;
  resetEnvCache();
});

afterAll(async () => {
  if (previousAdmins === undefined) delete process.env.ADMIN_EMAILS;
  else process.env.ADMIN_EMAILS = previousAdmins;
  resetEnvCache();
  await prisma.user.deleteMany({ where: { email: { endsWith: `-${tag}@example.com` } } });
});

const signIn = (user: { id: string; email: string }) =>
  auth.createSessionToken({ userId: user.id, email: user.email, merchantId: null });

describe("platform admin access", () => {
  it("can't be claimed by signing up with an admin's address", async () => {
    await expect(
      auth.registerUser({ name: "Mallory", email: adminEmail, password })
    ).rejects.toBeInstanceOf(auth.EmailInUseError);
  });

  it("needs a confirmed email", async () => {
    const user = await prisma.user.create({ data: { name: "Boss", email: adminEmail } });
    const session = await auth.resolveSession(await signIn(user));
    expect(session).not.toBeNull();
    expect(await auth.onlyAdmin(session)).toBeNull();
    await prisma.user.update({ where: { id: user.id }, data: { emailVerified: new Date() } });
    expect((await auth.onlyAdmin(session))?.email).toBe(adminEmail);
  });
});

describe("sessions", () => {
  it("end when the account's sessions are revoked or the account is gone", async () => {
    const user = await prisma.user.create({ data: { name: "A", email: `a-${tag}@example.com` } });
    const token = await signIn(user);
    expect(await auth.resolveSession(token)).not.toBeNull();
    await prisma.user.update({
      where: { id: user.id },
      data: { sessionsValidFrom: new Date(Date.now() + 2_000) },
    });
    expect(await auth.resolveSession(token)).toBeNull();
    await prisma.user.delete({ where: { id: user.id } });
    expect(await auth.resolveSession(token)).toBeNull();
  });

  it("Google sign-in locks out whoever pre-registered the address", async () => {
    const email = `victim-${tag}@example.com`;
    await auth.registerUser({ name: "Mallory", email, password });
    const { payload, token } = await auth.upsertGoogleUser({ googleId: `g-${tag}`, email, name: "Victim" });
    await expect(auth.authenticate(email, password)).rejects.toBeInstanceOf(auth.InvalidCredentialsError);
    expect(await auth.reauthenticate(payload.userId, password)).toBe(false);
    expect((await auth.resolveSession(token))?.userId).toBe(payload.userId);
  });
});

describe("shared rate limit", () => {
  it("counts parallel attempts exactly and opens again after the window", async () => {
    const opts = { limit: 5, windowMs: 1_500 };
    const tries = await Promise.all(Array.from({ length: 9 }, () => sharedRateLimit(`t-${tag}`, opts)));
    expect(tries.filter((r) => r.ok)).toHaveLength(5);
    await new Promise((r) => setTimeout(r, 1_600));
    expect((await sharedRateLimit(`t-${tag}`, opts)).ok).toBe(true);
  });
});
