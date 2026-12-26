import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import * as access from "@/lib/authz/business-access";
import { saveStoreNameAction } from "@/app/dashboard/settings/actions";

// Files share one module registry: reload, so another file's mocks don't reach these.
vi.hoisted(() => vi.resetModules());
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
let businessId: string;
let otherBusinessId: string;
let storeId: string;
let otherStoreId: string;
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
  await prisma.merchant.update({ where: { id: storeId }, data: { name: "Old Name" } });
  await prisma.businessAuditEvent.deleteMany({ where: { businessId } });
});

afterAll(async () => {
  requireAccess.mockRestore();
  await prisma.merchant.deleteMany({ where: { id: { in: [storeId, otherStoreId] } } });
  await prisma.business.deleteMany({ where: { id: { in: [businessId, otherBusinessId] } } });
});

describe("renaming a store", () => {
  it("changes only the name, and records who changed it", async () => {
    const before = await store();
    expect(await save("  Ada   Styles ")).toEqual({ error: null, ok: true });
    const after = await store();
    expect(after.name).toBe("Ada Styles");
    expect([after.slug, after.storeCode]).toEqual([before.slug, before.storeCode]);
    const business = await prisma.business.findUniqueOrThrow({ where: { id: businessId } });
    expect(business.name).toBe("Registered a");
    const events = await prisma.businessAuditEvent.findMany({ where: { businessId } });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      event: "STORE_RENAMED",
      branchId: storeId,
      metadata: { from: "Old Name", to: "Ada Styles" },
    });
  });

  it("does not record a save that changes nothing", async () => {
    expect((await save("Old Name")).ok).toBe(true);
    expect(await prisma.businessAuditEvent.count({ where: { businessId } })).toBe(0);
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
