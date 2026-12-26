import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/business/scope", () => ({ getDashboardScope: vi.fn() }));
vi.mock("@/lib/flyers/store-flyer", async (original) => ({
  ...(await original<typeof import("@/lib/flyers/store-flyer")>()),
  renderStoreFlyer: vi.fn(async () => Buffer.from("png")),
}));

import { GET } from "@/app/api/storefront/flyer/[branchId]/route";
import { getDashboardScope } from "@/lib/business/scope";
import { encryptString } from "@/lib/crypto";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { renderStoreFlyer } from "@/lib/flyers/store-flyer";
import { resolveStoreNumber } from "@/lib/whatsapp/store-number";

const suffix = `${Date.now()}`;
const SHARED = "2347044860938";
const originalNumber = env().WHATSAPP_PUBLIC_NUMBER;
let businessId: string;
let storeId: string;

const connect = (data: Record<string, unknown> = {}) =>
  prisma.business.update({
    where: { id: businessId },
    data: {
      waStatus: "connected",
      waPhoneNumberId: suffix,
      waDisplayNumber: "+234 803 123 4567",
      waAccessTokenEnc: encryptString("own-token"),
      ...data,
    },
  });
const flyer = async () => {
  const response = await GET(new Request("http://localhost/flyer"), {
    params: Promise.resolve({ branchId: storeId }),
  });
  expect(response.status).toBe(200);
  return vi.mocked(renderStoreFlyer).mock.lastCall![0];
};
const metaAnswers = (body: unknown, status = 200) =>
  vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify(body), { status }));

beforeAll(async () => {
  env().WHATSAPP_PUBLIC_NUMBER = SHARED;
  const business = await prisma.business.create({
    data: { name: "Number Test", slug: `number-${suffix}` },
  });
  businessId = business.id;
  const store = await prisma.merchant.create({
    data: {
      name: "Number Store",
      slug: `number-${suffix}`,
      storeCode: `NUM${suffix.slice(-9)}`,
      email: "n@example.test",
      businessId,
    },
  });
  storeId = store.id;
  vi.mocked(getDashboardScope).mockResolvedValue({ branchIds: [storeId] } as never);
});

beforeEach(async () => {
  await prisma.business.update({
    where: { id: businessId },
    data: { waStatus: "none", waPhoneNumberId: null, waDisplayNumber: null, waAccessTokenEnc: null },
  });
});

afterEach(() => {
  if (vi.isMockFunction(globalThis.fetch)) vi.mocked(globalThis.fetch).mockRestore();
});

afterAll(async () => {
  env().WHATSAPP_PUBLIC_NUMBER = originalNumber;
  await prisma.merchant.deleteMany({ where: { businessId } });
  await prisma.business.delete({ where: { id: businessId } });
  await prisma.$disconnect();
});

describe("the WhatsApp number a store shares", () => {
  it("is the shared number until the store adds its own", async () => {
    expect(await flyer()).toMatchObject({
      whatsappNumber: "0704 486 0938",
      waLink: expect.stringContaining(`wa.me/${SHARED}?`),
      ownNumber: false,
    });
  });

  it("is the store's own number once connected, in the text and the QR code", async () => {
    await connect();
    expect(await flyer()).toMatchObject({
      whatsappNumber: "0803 123 4567",
      waLink: expect.stringMatching(/wa\.me\/2348031234567\?text=START%20NUM/),
      ownNumber: true,
    });
  });

  it("writes a foreign number in full", async () => {
    await connect({ waDisplayNumber: "+1 555-123-4567" });
    expect((await flyer()).whatsappNumber).toBe("+15551234567");
  });

  it.each([
    ["still connecting", { waStatus: "connecting" }],
    ["unreadable access", { waAccessTokenEnc: "broken" }],
  ])("stays the shared number when the store's can't take orders: %s", async (_name, data) => {
    await connect(data);
    expect(await resolveStoreNumber(businessId)).toEqual({ digits: SHARED, own: false });
  });

  it("asks Meta when the store's number wasn't saved", async () => {
    await connect({ waDisplayNumber: null });
    const fetch = metaAnswers({ display_phone_number: "+234 803 123 4567" });
    expect(await resolveStoreNumber(businessId)).toEqual({ digits: "2348031234567", own: true });
    expect(String(fetch.mock.lastCall![0])).toContain(`/${suffix}?`);
  });

  it("falls back to the shared number when Meta doesn't answer", async () => {
    await connect({ waDisplayNumber: null });
    metaAnswers({}, 500);
    expect(await resolveStoreNumber(businessId)).toEqual({ digits: SHARED, own: false });
  });
});
