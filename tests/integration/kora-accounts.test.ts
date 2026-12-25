import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { resetEnvCache } from "@/lib/env";
import * as gateway from "@/lib/payments/gateway";
import * as auth from "@/lib/auth";
import {
  latestPayoutAccounts,
  markKoraReady,
  reportKoraProblem,
  revealAccountNumber,
  saveKoraReference,
} from "@/lib/merchants/kora-accounts";
import { saveSettlementAccount } from "@/lib/merchants/service";

const ADMIN = "admin@example.com";
const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const previousProvider = process.env.PAYMENT_PROVIDER;
const merchants: string[] = [];
let businessId: string;
let bankCheck: { mockRestore: () => void };
let bankUp = true;
let n = 0;

async function makeMerchant(business?: string): Promise<string> {
  n += 1;
  const merchant = await prisma.merchant.create({
    data: {
      name: `Kora Shop ${n}`,
      slug: `kora-${n}-${suffix}`,
      storeCode: `K${n}${suffix.toUpperCase()}`,
      email: "shop@example.com",
      businessId: business,
    },
  });
  merchants.push(merchant.id);
  return merchant.id;
}

const save = (merchantId: string, accountNumber: string) =>
  saveSettlementAccount({
    merchantId,
    bankCode: "058",
    bankName: "Guaranty Trust Bank",
    accountNumber,
    resolvedAccountName: "NAME FROM THE BROWSER",
    actorEmail: "shop@example.com",
  });

const ref = (code: string) => `KPY-SPA-${code}${suffix}`;
const load = (id: string) =>
  prisma.merchantPaymentProfile.findUniqueOrThrow({ where: { id } });

async function makeReady(merchantId: string, accountNumber: string, reference: string) {
  const { profileId } = await save(merchantId, accountNumber);
  await saveKoraReference(profileId, reference, ADMIN);
  await markKoraReady(profileId, reference, ADMIN);
  return profileId;
}

beforeAll(async () => {
  process.env.PAYMENT_PROVIDER = "KORA";
  resetEnvCache();
  bankCheck = vi
    .spyOn(gateway, "validateSettlementAccount")
    .mockImplementation(async () =>
      bankUp
        ? { status: "VALIDATED", accountName: "NAME FROM THE BANK" }
        : { status: "PROVIDER_ERROR", message: "down" }
    );
  const business = await prisma.business.create({
    data: { name: "Kora Group", slug: `kora-group-${suffix}` } as never,
  });
  businessId = business.id;
});

beforeEach(() => {
  bankUp = true;
});

afterAll(async () => {
  bankCheck.mockRestore();
  if (previousProvider === undefined) delete process.env.PAYMENT_PROVIDER;
  else process.env.PAYMENT_PROVIDER = previousProvider;
  resetEnvCache();
  await prisma.merchant.deleteMany({ where: { id: { in: merchants } } });
  if (businessId) await prisma.business.delete({ where: { id: businessId } });
});

describe("Kora payout account setup", () => {
  it("waits for approval and trusts only the bank's account name", async () => {
    const { profileId } = await save(await makeMerchant(), "0123456789");
    const profile = await load(profileId);
    expect(profile).toMatchObject({
      koraStatus: "WAITING",
      active: false,
      accountName: "NAME FROM THE BANK",
    });
  });

  it("can't be marked ready without a saved reference", async () => {
    const { profileId } = await save(await makeMerchant(), "0123456789");
    await expect(markKoraReady(profileId, "", ADMIN)).rejects.toThrow(/changed/);
    await expect(saveKoraReference(profileId, "KPY-SAS-123456", ADMIN)).rejects.toThrow(/KPY-SPA-/);
    expect((await load(profileId)).active).toBe(false);
  });

  it("keeps the old account in use until the new one is ready", async () => {
    const merchantId = await makeMerchant();
    const first = await makeReady(merchantId, "1111111111", ref("old"));
    const { profileId: second } = await save(merchantId, "2222222222");
    expect((await load(first)).active).toBe(true);

    const listed = await latestPayoutAccounts([merchantId]);
    expect(listed.map((p) => p.id)).toEqual([second]);

    await saveKoraReference(second, ref("new"), ADMIN);
    expect((await load(first)).active).toBe(true);
    await markKoraReady(second, ref("new"), ADMIN);

    expect(await load(first)).toMatchObject({ active: false, subaccountStatus: "REPLACED" });
    expect(await load(second)).toMatchObject({ active: true, koraStatus: "READY", koraReadyBy: ADMIN });
  });

  it("refuses to act on an account the merchant has replaced", async () => {
    const merchantId = await makeMerchant();
    const { profileId: stale } = await save(merchantId, "3333333333");
    await save(merchantId, "4444444444");
    await expect(saveKoraReference(stale, ref("stale"), ADMIN)).rejects.toThrow(/since changed/);
    await expect(revealAccountNumber(stale, ADMIN)).rejects.toThrow(/since changed/);
  });

  it("refuses approval when the reference changed meanwhile", async () => {
    const { profileId } = await save(await makeMerchant(), "5555555555");
    await saveKoraReference(profileId, ref("first"), ADMIN);
    await saveKoraReference(profileId, ref("second"), ADMIN);
    await expect(markKoraReady(profileId, ref("first"), ADMIN)).rejects.toThrow(/changed/);
  });

  it("shares a reference only between branches using the same bank account", async () => {
    const branchA = await makeMerchant(businessId);
    const branchB = await makeMerchant(businessId);
    const stranger = await makeMerchant();
    const shared = ref("shared");
    await makeReady(branchA, "6666666666", shared);

    const { profileId: strangerProfile } = await save(stranger, "6666666666");
    await expect(saveKoraReference(strangerProfile, shared, ADMIN)).rejects.toThrow(/already belongs/);

    const { profileId: wrong } = await save(branchB, "7777777777");
    await expect(saveKoraReference(wrong, shared, ADMIN)).rejects.toThrow(/already belongs/);

    const { profileId: right } = await save(branchB, "6666666666");
    await saveKoraReference(right, shared, ADMIN);
    expect((await load(right)).koraStatus).toBe("ADDED");
  });

  it("stops when the bank can't confirm the name", async () => {
    bankUp = false;
    const { profileId } = await save(await makeMerchant(), "8888888888");
    expect((await load(profileId)).accountName).toBeNull();
    await expect(saveKoraReference(profileId, ref("noname"), ADMIN)).rejects.toThrow(/hasn't confirmed/);
    bankUp = true;
    await saveKoraReference(profileId, ref("noname"), ADMIN);
    expect((await load(profileId)).accountName).toBe("NAME FROM THE BANK");
  });

  it("records who viewed a number without storing the number", async () => {
    const merchantId = await makeMerchant();
    const { profileId } = await save(merchantId, "9876543210");
    expect(await revealAccountNumber(profileId, ADMIN)).toBe("9876543210");
    const events = await prisma.auditEvent.findMany({ where: { merchantId } });
    const view = events.find((e) => e.event.includes("viewed"));
    expect(view?.metadata).toMatchObject({ adminEmail: ADMIN });
    expect(JSON.stringify(events)).not.toContain("9876543210");
  });

  it("shows a problem, and clears it once fixed", async () => {
    const { profileId } = await save(await makeMerchant(), "1212121212");
    await reportKoraProblem(profileId, "Name doesn't match", ADMIN);
    expect(await load(profileId)).toMatchObject({ koraStatus: "PROBLEM", koraProblem: "Name doesn't match" });
    await saveKoraReference(profileId, ref("fixed"), ADMIN);
    expect(await load(profileId)).toMatchObject({ koraStatus: "ADDED", koraProblem: null });
  });
});

describe("Kora setup actions", () => {
  it("refuse non-admins and wrong passwords", async () => {
    const actions = await import("@/app/admin/merchants/kora-actions");
    const { profileId } = await save(await makeMerchant(), "3434343434");
    const form = new FormData();
    form.set("profileId", profileId);
    form.set("password", "wrong");
    form.set("reference", ref("action"));
    form.set("expectedRef", ref("action"));
    form.set("reason", "Something is wrong");
    const prev = { error: null, accountNumber: null };

    const session = vi.spyOn(auth, "getAdminSession").mockResolvedValue(null);
    const password = vi.spyOn(auth, "reauthenticate").mockResolvedValue(false);
    try {
      for (const action of [
        actions.revealAccountAction,
        actions.saveReferenceAction,
        actions.markReadyAction,
        actions.reportProblemAction,
      ]) {
        expect((await action(prev, form)).error).toMatch(/admin session/);
      }
      session.mockResolvedValue({ userId: "admin", email: ADMIN } as never);
      for (const action of [actions.revealAccountAction, actions.markReadyAction]) {
        expect(await action(prev, form)).toEqual({
          error: "That password is wrong.",
          accountNumber: null,
        });
      }
      expect((await load(profileId)).koraStatus).toBe("WAITING");
    } finally {
      session.mockRestore();
      password.mockRestore();
    }
  });
});
