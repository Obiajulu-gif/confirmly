import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import * as access from "@/lib/authz/business-access";
import { saveStoreNameAction } from "@/app/dashboard/settings/actions";
import {
  codeFromName,
  findActiveStoreByCode,
  isStoreIdentityTaken,
} from "@/lib/merchants/store-code";
import { processInboundMessage } from "@/lib/orders/engine";
import * as outbound from "@/lib/orders/outbound";

// Files share one module registry: reload, so another file's mocks don't reach these.
vi.hoisted(() => vi.resetModules());
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const tag = suffix.toUpperCase().slice(-8);
const OLD = `OLD${tag}`;
const waId = `23481${String(Date.now()).slice(-8)}`;
let businessId: string;
let otherBusinessId: string;
let storeId: string;
let otherStoreId: string;
vi.spyOn(outbound, "sendToCustomer").mockResolvedValue(undefined as never);
const requireAccess = vi.spyOn(access, "requireBranchAccess");

const save = (name: string, id = storeId) => {
  const form = new FormData();
  form.set("storeId", id);
  form.set("name", name);
  return saveStoreNameAction({ error: null, ok: false }, form);
};
const signIn = (role: "MERCHANT" | "BRANCH_AGENT") => {
  const session = {
    userId: `user-${suffix}`,
    email: "owner@example.test",
    membershipId: "m",
    businessId,
    role,
    assignedBranchId: role === "BRANCH_AGENT" ? storeId : null,
  };
  // Keep the real access rule; only the signed-in person is made up.
  requireAccess.mockImplementation(async (id) => {
    if (!(await access.canAccessBranch(session, id))) {
      throw new access.BusinessAccessError("No access to this branch", 403);
    }
    return session;
  });
};
const store = (id = storeId) => prisma.merchant.findUniqueOrThrow({ where: { id } });

beforeAll(async () => {
  const business = (n: string) =>
    prisma.business.create({ data: { name: `Registered ${n}`, slug: `sn-${n}-${suffix}` } });
  const shop = (n: string, id: string) =>
    prisma.merchant.create({
      data: {
        name: "Old Name",
        slug: `sn-${n}-${suffix}`,
        storeCode: `SN${n}${suffix}`.toUpperCase(),
        email: "owner@example.test",
        businessId: id,
      },
    });
  businessId = (await business("a")).id;
  otherBusinessId = (await business("b")).id;
  storeId = (await shop("a", businessId)).id;
  otherStoreId = (await shop("b", otherBusinessId)).id;
});

beforeEach(async () => {
  signIn("MERCHANT");
  await prisma.storeCodeAlias.deleteMany({ where: { merchantId: storeId } });
  await prisma.merchant.update({
    where: { id: storeId },
    data: { name: "Old Name", storeCode: OLD, active: true },
  });
  await prisma.rateLimit.deleteMany({});
  await prisma.businessAuditEvent.deleteMany({ where: { businessId } });
});

afterAll(async () => {
  requireAccess.mockRestore();
  await prisma.waSession.deleteMany({ where: { waId } });
  await prisma.merchant.deleteMany({ where: { id: { in: [storeId, otherStoreId] } } });
  await prisma.business.deleteMany({ where: { id: { in: [businessId, otherBusinessId] } } });
});

describe("renaming a store", () => {
  it("changes the name and code, and records who changed them", async () => {
    const before = await store();
    const code = `ADA${tag}`;
    expect(await save(`  Ada   ${tag} `)).toEqual({ error: null, ok: true, storeCode: code });
    const after = await store();
    expect(after).toMatchObject({ name: `Ada ${tag}`, storeCode: code, slug: before.slug });
    const business = await prisma.business.findUniqueOrThrow({ where: { id: businessId } });
    expect(business.name).toBe("Registered a");
    const events = await prisma.businessAuditEvent.findMany({ where: { businessId } });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      event: "STORE_RENAMED",
      branchId: storeId,
      metadata: { from: "Old Name", to: `Ada ${tag}`, oldCode: OLD, newCode: code },
    });
  });

  it("opens the same store from every code it has had", async () => {
    await save(`One ${tag}`);
    await save(`Two ${tag}`);
    for (const code of [OLD, `ONE${tag}`, `TWO${tag}`, `one-${tag}`]) {
      expect((await findActiveStoreByCode(code))?.id).toBe(storeId);
    }
    await prisma.merchant.update({ where: { id: storeId }, data: { active: false } });
    expect(await findActiveStoreByCode(OLD)).toBeNull();
  });

  it("lets a customer order with an old QR code", async () => {
    await save(`Two ${tag}`);
    await processInboundMessage({
      providerMessageId: `m-${suffix}`,
      from: waId,
      profileName: "Ngozi",
      timestamp: new Date(),
      kind: "text",
      text: `START ${OLD}`,
    } as Parameters<typeof processInboundMessage>[0]);
    const session = await prisma.waSession.findUniqueOrThrow({ where: { waId } });
    expect(session.activeMerchantId).toBe(storeId);
  });

  it("never gives a store's old code to someone else", async () => {
    await save(`Two ${tag}`);
    expect(await isStoreIdentityTaken("free-link", OLD)).toBe(true);
    const other = await prisma.merchant.create({
      data: {
        name: "Rival",
        slug: `rival-${suffix}`,
        storeCode: `RIVAL${tag}`,
        email: "r@example.test",
        businessId,
      },
    });
    const result = await save(`Old ${tag}`, other.id);
    expect(result.storeCode).toBe(`${OLD}2`);
    expect((await findActiveStoreByCode(OLD))?.id).toBe(storeId);
    await prisma.merchant.delete({ where: { id: other.id } });
  });

  it("gives a store its own code back when it returns to an earlier name", async () => {
    await save(`Two ${tag}`);
    expect((await save(`Old ${tag}`)).storeCode).toBe(OLD);
    const aliases = await prisma.storeCodeAlias.findMany({ where: { merchantId: storeId } });
    expect(aliases.map((a) => a.code)).toEqual([`TWO${tag}`]);
  });

  it("uses one code when the button is pressed twice", async () => {
    const [a, b] = await Promise.all([save(`Two ${tag}`), save(`Two ${tag}`)]);
    expect([a.storeCode, b.storeCode]).toEqual([`TWO${tag}`, `TWO${tag}`]);
    expect(await prisma.businessAuditEvent.count({ where: { businessId } })).toBe(1);
  });

  it.each([
    ["Ada's Styles & Co.", "ADASSTYLESCO"],
    ["Café Zoë", "CAFEZOE"],
    ["愛", "STORE"],
  ])("makes a code customers can type: %s", (name, code) => {
    expect(codeFromName(name)).toBe(code);
  });

  it.each(["", " A ", "!!!", "\u200b\u200b\u200b", "x".repeat(101)])(
    "refuses an unusable name (%j)",
    async (name) => {
      const result = await save(name);
      expect(result.ok).toBe(false);
      expect(result.error).toBeTruthy();
      expect((await store()).name).toBe("Old Name");
    }
  );

  it("refuses branch staff, even for their own branch", async () => {
    signIn("BRANCH_AGENT");
    expect((await save("Staff Pick")).ok).toBe(false);
    expect((await store()).name).toBe("Old Name");
  });

  it("refuses another business's store", async () => {
    expect((await save("Taken Over", otherStoreId)).ok).toBe(false);
    expect((await store(otherStoreId)).name).toBe("Old Name");
  });

  it("refuses someone who is signed out", async () => {
    requireAccess.mockRejectedValue(new access.BusinessAccessError("Not signed in", 401));
    expect((await save("No One")).ok).toBe(false);
    expect((await store()).name).toBe("Old Name");
  });
});
