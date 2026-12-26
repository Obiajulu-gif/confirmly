import { beforeAll, describe, expect, it, vi } from "vitest";

import { encryptString } from "@/lib/crypto";
import { prisma } from "@/lib/db";
import { resetEnvCache } from "@/lib/env";
import * as scope from "@/lib/business/scope";
import * as access from "@/lib/authz/business-access";
import { saveNamesAction } from "@/app/dashboard/settings/actions";
import { shareLocationAction } from "@/app/locate/[token]/actions";
import * as cache from "next/cache";
import { currentWaCreds, runWithWaCreds } from "@/lib/whatsapp/context";
import {
  publicNumberFor,
  rememberCustomerNumber,
  resolveWaCredsByPhoneNumberId,
  withCustomerSender,
} from "@/lib/whatsapp/credentials";
import { createFlowSession } from "@/lib/whatsapp/flow-session";
import { resolveFlowScreen } from "@/lib/whatsapp/flow-screens";
import { locationLink } from "@/lib/whatsapp/locate-link";
import { ensureBusinessFlow, FLOW_VERSION } from "@/lib/whatsapp/number-flow";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

/** A business with its own number, a customer on it, and a second business. */
const tag = Date.now().toString(36);
const phoneNumberId = `9${Date.now()}`;
// Unique per run, so the file can run twice on one database.
const wabaId = `5${Date.now()}`;
const waId = `234${Date.now().toString().slice(-10)}`;
let businessId: string;
let merchantId: string;

beforeAll(async () => {
  process.env.ENCRYPTION_KEY ??= "0".repeat(64);
  process.env.RECEIPT_TOKEN_SECRET ??= "integration-secret-long-enough";
  resetEnvCache();
  const business = await prisma.business.create({
    data: {
      name: "Own Number Ltd", slug: `own-${tag}`, waStatus: "connected",
      waPhoneNumberId: phoneNumberId, wabaId, waDisplayNumber: "+234 912 000 0000",
      waAccessTokenEnc: encryptString("merchant-token"), waConnectedAt: new Date(),
    },
  });
  businessId = business.id;
  const store = (name: string, owner: string | null) =>
    prisma.merchant.create({
      data: {
        name, slug: `${name}-${tag}`.toLowerCase(), storeCode: `${name}${tag}`.toUpperCase(),
        email: "x@example.com", businessId: owner, deliveryBaseFeeKobo: 100_00,
        deliveryPerKmKobo: 10_00, storeLatitude: 6.6, storeLongitude: 3.35,
        products: { create: { name: "Rice", priceKobo: 5000_00, stockQuantity: 5, active: true } },
      },
    });
  merchantId = (await store("Own", businessId)).id;
  await store("Other", null);
  await prisma.customer.create({ data: { merchantId, waId, phoneNumber: waId } });
});

const sender = () => withCustomerSender(merchantId, waId, async () => currentWaCreds()?.phoneNumberId ?? null);

describe("a merchant's own number", () => {
  it("sends receipts from the number the customer last wrote to", async () => {
    expect(await sender()).toBeNull();
    const creds = await resolveWaCredsByPhoneNumberId(phoneNumberId);
    await runWithWaCreds(creds, () => rememberCustomerNumber(waId));
    expect(await sender()).toBe(phoneNumberId);
    // Back on the shared number.
    await prisma.waSession.create({ data: { waId, activeMerchantId: merchantId } });
    await runWithWaCreds(null, () => rememberCustomerNumber(waId));
    expect(await sender()).toBeNull();
  });

  it("is the number on store links, only while connected", async () => {
    expect(await publicNumberFor({ waStatus: "connected", waDisplayNumber: "+234 912 000 0000" })).toBe("2349120000000");
    expect(await publicNumberFor({ waStatus: "none", waDisplayNumber: "+234 912 000 0000" })).not.toBe("2349120000000");
  });

  it("installs the order form once, and keeps Meta's reason when refused", async () => {
    const { generateKeyPairSync } = await import("node:crypto");
    process.env.WHATSAPP_FLOW_PRIVATE_KEY = generateKeyPairSync("rsa", { modulusLength: 2048 })
      .privateKey.export({ type: "pkcs8", format: "pem" }).toString();
    process.env.APP_URL = "https://shop.example.com";
    resetEnvCache();
    const calls: string[] = [];
    let refuse = true;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      const path = String(url).split("/").slice(4).join("/");
      calls.push(path);
      if (path.endsWith("/publish") && refuse) {
        return Response.json({ error: { message: "Blocked by Integrity", code: 139000 } }, { status: 400 });
      }
      return Response.json(path === `${wabaId}/flows` ? { id: "777", validation_errors: [] } : { success: true });
    }));
    try {
      expect(await ensureBusinessFlow(phoneNumberId)).toBeNull();
      const where = { phoneNumberId };
      expect(await prisma.whatsAppNumberFlow.findUniqueOrThrow({ where })).toMatchObject({
        flowId: "777", published: false, error: expect.stringContaining("139000"),
      });
      // Left alone for an hour, then the same draft is published.
      calls.length = 0;
      expect(await ensureBusinessFlow(phoneNumberId)).toBeNull();
      expect(calls).toEqual([]);
      refuse = false;
      await prisma.$executeRaw`UPDATE "WhatsAppNumberFlow" SET "updatedAt" = now() - interval '2 hours' WHERE "phoneNumberId" = ${phoneNumberId}`;
      expect(await ensureBusinessFlow(phoneNumberId)).toBe("777");
      expect(calls).toEqual([`${phoneNumberId}/whatsapp_business_encryption`, "777/publish"]);
      calls.length = 0;
      expect(await ensureBusinessFlow(phoneNumberId)).toBe("777");
      expect(calls).toEqual([]);
      expect((await prisma.whatsAppNumberFlow.findUniqueOrThrow({ where })).version).toBe(FLOW_VERSION);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("prices delivery to the location shared from the form's link", async () => {
    const { session } = await createFlowSession({
      waId,
      state: { current: true, businessId, merchantId, storeName: "Own" },
    });
    const fresh = () => prisma.whatsAppFlowSession.findUniqueOrThrow({ where: { id: session.id } });
    const step = async (screen: string, data: Record<string, unknown>) =>
      resolveFlowScreen({ action: "data_exchange", screen, data, session: await fresh(), flowToken: "t" });

    await prisma.customer.updateMany({ where: { merchantId, waId }, data: { lastLocationAt: null } });
    const opened = await step("ONBOARDING", { name: "Ada Obi", email: "ada@example.com" });
    expect(opened.screen).toBe("SHOP");
    const product = await prisma.product.findFirstOrThrow({ where: { merchantId } });
    const state = (await fresh()).state as object;
    await prisma.whatsAppFlowSession.update({
      where: { id: session.id },
      data: {
        currentScreen: "DELIVERY",
        state: { ...state, items: [{ productId: product.id, name: "Rice", quantity: 1, unitPriceKobo: 500000, lineKobo: 500000 }] },
      },
    });

    const before = await step("DELIVERY", { delivery_zone: "SHARED_PIN", address: "" });
    expect(before.data.error_message).toContain("Share my location");
    expect(before.data.show_location_link).toBe(true);
    const link = String(before.data.location_url);
    expect(link).toBe(locationLink(session.id));

    const token = link.split("/locate/")[1]!;
    expect((await shareLocationAction(`${token}x`, "6.61, 3.36")).error).toContain("expired");
    expect((await shareLocationAction(token, "not a place")).error).toBeTruthy();
    expect(await shareLocationAction(token, "6.61, 3.36")).toEqual({ error: null });

    const after = await step("DELIVERY", { delivery_zone: "SHARED_PIN", address: "" });
    const ids = (after.data.zones as Array<{ id: string }>).map((zone) => zone.id);
    expect(ids).not.toContain("SHARED_PIN");
    expect(after.data.has_zones).toBe(true);
  });

  it("lets the owner rename the store without changing its code", async () => {
    vi.spyOn(access, "requireMerchantRole").mockResolvedValue({ businessId, userId: null } as never);
    vi.spyOn(scope, "getBranchContext").mockResolvedValue({ branchId: merchantId } as never);
    const save = (value: string) => {
      const form = new FormData();
      form.set("storeName", value);
      return saveNamesAction({ error: null, ok: false }, form);
    };
    expect((await save(" ")).ok).toBe(false);
    const { storeCode } = await prisma.merchant.findUniqueOrThrow({ where: { id: merchantId } });
    expect(await save("Ada Fabrics")).toEqual({ error: null, ok: true });
    expect(await prisma.merchant.findUniqueOrThrow({ where: { id: merchantId } })).toMatchObject({ name: "Ada Fabrics", storeCode });
    expect((await prisma.business.findUniqueOrThrow({ where: { id: businessId } })).name).toBe("Ada Fabrics");
    expect(cache.revalidatePath).toHaveBeenCalled();
    vi.restoreAllMocks();
  });
});
