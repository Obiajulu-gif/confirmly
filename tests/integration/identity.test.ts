import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { resetEnvCache } from "@/lib/env";
import * as auth from "@/lib/auth";
import * as kora from "@/lib/kora/client";
import { finishOnboardingAction, verifyIdentityAction } from "@/app/onboarding/actions";
import { MAX_IDENTITY_CHECKS_PER_DAY, needsIdentityCheck } from "@/lib/merchants/identity";

const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const email = `identity-${suffix}@example.com`;
const BLANK = { error: null, resolvedAccountName: null, notice: null };
const saved = { on: process.env.KORA_IDENTITY_ENABLED, provider: process.env.PAYMENT_PROVIDER };
let userId: string;
let merchantId: string;

const request = vi.spyOn(kora, "koraRequest");
const answer = (first: boolean, last: boolean, dob: boolean) =>
  request.mockResolvedValue({
    status: true,
    data: {
      reference: "VR-test",
      validation: {
        first_name: { match: first },
        last_name: { match: last },
        date_of_birth: { match: dob },
      },
    },
  } as never);
const submit = (changes: Record<string, string> = {}) => {
  const form = new FormData();
  const fields = {
    idType: "BVN", idNumber: "22222222222", firstName: "Ada", lastName: "Obi",
    dateOfBirth: "1990-01-01", consent: "on", ...changes,
  };
  for (const [k, v] of Object.entries(fields)) if (v) form.set(k, v);
  return verifyIdentityAction(BLANK, form);
};
const flag = (on: boolean) => {
  process.env.KORA_IDENTITY_ENABLED = String(on);
  process.env.PAYMENT_PROVIDER = "KORA";
  resetEnvCache();
};
const rows = () => prisma.identityCheck.findMany({ where: { userId } });

beforeAll(async () => {
  userId = (await prisma.user.create({ data: { name: "Ada Obi", email, passwordHash: "x" } })).id;
  merchantId = (
    await prisma.merchant.create({
      data: {
        name: `Identity Shop ${suffix}`, slug: `identity-${suffix}`,
        storeCode: `I${suffix.toUpperCase()}`, email,
        memberships: { create: { userId, role: "OWNER" } },
      },
    })
  ).id;
  vi.spyOn(auth, "getMerchantSession").mockResolvedValue({ userId, email, merchantId } as never);
});

beforeEach(async () => {
  await prisma.identityCheck.deleteMany({ where: { userId } });
  request.mockReset();
  flag(true);
});

afterAll(async () => {
  vi.restoreAllMocks();
  for (const [key, value] of [["KORA_IDENTITY_ENABLED", saved.on], ["PAYMENT_PROVIDER", saved.provider]] as const) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  resetEnvCache();
  await prisma.merchant.delete({ where: { id: merchantId } });
  await prisma.user.delete({ where: { id: userId } });
});

describe("owner identity check", () => {
  it("is not asked for while switched off", async () => {
    flag(false);
    expect(await needsIdentityCheck(userId)).toBe(false);
  });

  it("passes on a full match and never stores the full number", async () => {
    answer(true, true, true);
    await expect(submit()).rejects.toThrow("NEXT_REDIRECT");
    const [row] = await rows();
    expect(row).toMatchObject({ status: "VERIFIED", last4: "2222", providerReference: "VR-test" });
    expect(JSON.stringify(row)).not.toContain("22222222222");
    expect(await needsIdentityCheck(userId)).toBe(false);
  });

  it("fails when any part differs, without saying which", async () => {
    answer(true, true, false);
    const { error } = await submit();
    expect(error).toContain("don't match");
    expect(error).not.toMatch(/birth|name/i);
    expect(await needsIdentityCheck(userId)).toBe(true);
  });

  it("does not count it against the merchant when the service is unavailable", async () => {
    request.mockRejectedValue(new kora.KoraError("You are not authorized to use this service", 403));
    expect((await submit()).error).toContain("can't check your details right now");
    expect(await rows()).toHaveLength(0);
  });

  it("stops after the daily limit, even for requests sent together", async () => {
    answer(false, false, false);
    await Promise.all(Array.from({ length: MAX_IDENTITY_CHECKS_PER_DAY + 3 }, () => submit()));
    expect(request.mock.calls.length).toBeLessThanOrEqual(MAX_IDENTITY_CHECKS_PER_DAY);
    for (let i = 0; i < MAX_IDENTITY_CHECKS_PER_DAY; i += 1) await submit();
    expect((await submit()).error).toContain("too many times");
    expect(request.mock.calls.length).toBeLessThanOrEqual(MAX_IDENTITY_CHECKS_PER_DAY);
  });

  it("refuses without consent or with a bad number, before calling anyone", async () => {
    expect((await submit({ consent: "" })).error).toContain("Tick the box");
    expect((await submit({ idNumber: "123" })).error).toContain("11 digits");
    expect(request).not.toHaveBeenCalled();
  });

  it("can't be skipped by finishing onboarding directly", async () => {
    await expect(finishOnboardingAction()).rejects.toThrow("NEXT_REDIRECT");
    const shop = await prisma.merchant.findUniqueOrThrow({ where: { id: merchantId } });
    expect(shop.onboardedAt).toBeNull();
  });
});
