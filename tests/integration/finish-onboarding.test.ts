import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import * as auth from "@/lib/auth";
import * as business from "@/lib/business/service";
import { finishOnboardingAction } from "@/app/onboarding/actions";

const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const email = `finish-${suffix}@example.com`;
let userId: string;
let merchantId: string;

const shop = () => prisma.merchant.findUniqueOrThrow({ where: { id: merchantId } });

beforeAll(async () => {
  const user = await prisma.user.create({
    data: { name: "Finish Owner", email, passwordHash: "x" },
  });
  userId = user.id;
  const merchant = await prisma.merchant.create({
    data: {
      name: `Finish Shop ${suffix}`,
      slug: `finish-${suffix}`,
      storeCode: `F${suffix.toUpperCase()}`,
      email,
      memberships: { create: { userId, role: "OWNER" } },
    },
  });
  merchantId = merchant.id;
  vi.spyOn(auth, "getMerchantSession").mockResolvedValue({ userId, email, merchantId } as never);
});

afterEach(() => {
  vi.mocked(business.createBusinessForOwner).mockRestore?.();
});

afterAll(async () => {
  vi.mocked(auth.getMerchantSession).mockRestore();
  const { businessId } = await shop();
  await prisma.merchant.delete({ where: { id: merchantId } });
  if (businessId) await prisma.business.delete({ where: { id: businessId } });
  await prisma.user.delete({ where: { id: userId } });
});

describe("finishing onboarding", () => {
  it("does not mark the shop finished when the business can't be created", async () => {
    vi.spyOn(business, "createBusinessForOwner").mockRejectedValue(new Error("database down"));
    await expect(finishOnboardingAction()).rejects.toThrow("database down");
    expect((await shop()).onboardedAt).toBeNull();
  });

  it("creates the business, then marks the shop finished", async () => {
    await expect(finishOnboardingAction()).rejects.toThrow("NEXT_REDIRECT");
    const done = await shop();
    expect(done.onboardedAt).not.toBeNull();
    expect(done.businessId).not.toBeNull();
    expect(
      await prisma.businessMembership.count({
        where: { userId, businessId: done.businessId!, role: "MERCHANT", status: "ACTIVE" },
      })
    ).toBe(1);
  });

  it("can be repeated without creating a second business", async () => {
    const before = (await shop()).businessId;
    await expect(finishOnboardingAction()).rejects.toThrow("NEXT_REDIRECT");
    expect((await shop()).businessId).toBe(before);
    expect(await prisma.businessMembership.count({ where: { userId } })).toBe(1);
  });
});
