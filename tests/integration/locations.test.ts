import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { WhatsAppFlowSession } from "@prisma/client";
import { prisma } from "@/lib/db";
import { resetEnvCache } from "@/lib/env";
import { findPlace } from "@/lib/geo";
import * as gigl from "@/lib/gigl/client";
import * as scope from "@/lib/business/scope";
import * as outbound from "@/lib/orders/outbound";
import * as cache from "next/cache";
import { processInboundMessage } from "@/lib/orders/engine";
import { EMPTY_DRAFT } from "@/lib/orders/draft";
import { createFlowSession, getValidFlowSession } from "@/lib/whatsapp/flow-session";
import { resolveFlowScreen } from "@/lib/whatsapp/flow-screens";
import { saveStoreLocationAction } from "@/app/dashboard/delivery/actions";

// Files share one module registry: reload, so another file's mocks don't reach these.
vi.hoisted(() => vi.resetModules());
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

// Customer and store locations: typed addresses, courier prices, chat and form.
const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const waId = `23480${String(Date.now()).slice(-8)}`;
const KEYS = ["GOOGLE_MAPS_API_KEY", "GIGL_EMAIL", "GIGL_PASSWORD", "DEMO_MODE"] as const;
const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
const setEnv = (values: Partial<Record<(typeof KEYS)[number], string>>) => {
  for (const [k, v] of Object.entries(values)) {
    if (v) process.env[k] = v;
    else delete process.env[k];
  }
  resetEnvCache();
};

let merchantId: string;
let productId: string;
let customerId: string;
let conversationId: string;
type Sent = Parameters<typeof outbound.sendToCustomer>[0];
const sent: Sent[] = [];
const google = vi.fn();
const price = vi.spyOn(gigl, "getGiglPrice");
const found = (types = ["street_address"]) => ({
  status: "OK",
  results: [
    {
      formatted_address: "12 Admiralty Way, Lekki, Lagos, Nigeria",
      types,
      geometry: { location: { lat: 6.4474, lng: 3.4723 } },
    },
  ],
});
const last = () => sent[sent.length - 1]!;
const rowIds = () => ((last() as { rows?: Array<{ id: string }> }).rows ?? []).map((r) => r.id);
let n = 0;
const say = (text: string | null, interactiveId: string | null = null) =>
  processInboundMessage({
    providerMessageId: `wamid.LOC-${suffix}-${++n}`,
    from: waId,
    profileName: "Ada",
    timestamp: new Date(),
    kind: interactiveId ? "list_reply" : "text",
    text,
    interactiveId,
    location: null,
    flowResponse: null,
    rawType: interactiveId ? "interactive" : "text",
  });
const draft = () => ({
  ...EMPTY_DRAFT,
  deliveryMethod: "DELIVERY" as const,
  items: [
    {
      searchTerm: "cake", quantity: 1, productId, productName: "Cake",
      unitPriceKobo: 500_000, status: "matched" as const,
      size: null, colour: null, variantId: null, variantLabel: null, alternatives: [],
    },
  ],
});

beforeAll(async () => {
  vi.stubGlobal("fetch", google);
  vi.spyOn(outbound, "sendToCustomer").mockImplementation(async (input) => {
    sent.push(input);
    return "mock";
  });
  const merchant = await prisma.merchant.create({
    data: {
      name: `Location Shop ${suffix}`, slug: `loc-${suffix}`, storeCode: `L${suffix.toUpperCase()}`,
      email: `loc-${suffix}@example.com`, storeLatitude: 6.5095, storeLongitude: 3.3711,
      products: { create: { name: "Cake", priceKobo: 500_000, stockQuantity: 9, active: true } },
    },
    include: { products: true },
  });
  merchantId = merchant.id;
  productId = merchant.products[0]!.id;
  const customer = await prisma.customer.create({
    data: { merchantId, waId, phoneNumber: waId, name: "Ada" },
  });
  customerId = customer.id;
  conversationId = (await prisma.conversation.create({ data: { merchantId, customerId } })).id;
  await prisma.waSession.create({ data: { waId, activeMerchantId: merchantId } });
});

beforeEach(async () => {
  sent.length = 0;
  setEnv({ GOOGLE_MAPS_API_KEY: "test", GIGL_EMAIL: "a@example.com", GIGL_PASSWORD: "x", DEMO_MODE: "true" });
  google.mockReset().mockImplementation(async () => Response.json(found()));
  price.mockReset().mockResolvedValue({ GrandTotal: 3500 } as never);
  await prisma.customer.update({
    where: { id: customerId },
    data: { lastLatitude: null, lastLongitude: null, lastLocationLabel: null, lastLocationAt: null },
  });
  await prisma.conversation.update({
    where: { id: conversationId },
    data: { draft: draft() as never, state: "COLLECTING_ORDER", pendingQuestion: null, automationMode: "AUTO" },
  });
});

afterAll(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setEnv(saved);
  await prisma.waSession.deleteMany({ where: { waId } });
  await prisma.order.deleteMany({ where: { merchantId } });
  await prisma.merchant.delete({ where: { id: merchantId } });
  vi.resetModules();
});

describe("finding a place", () => {
  it("reads coordinates and full map links without a lookup", async () => {
    expect(await findPlace("6.5244, 3.3792")).toMatchObject({ latitude: 6.5244, longitude: 3.3792 });
    expect(await findPlace("https://www.google.com/maps/@6.5,3.3,15z")).toMatchObject({ latitude: 6.5 });
    expect(google).not.toHaveBeenCalled();
  });
  it("opens the short links phones share, preferring the named place", async () => {
    const to = (location: string) => new Response(null, { status: 302, headers: { location } });
    google.mockResolvedValueOnce(
      to("https://www.google.com/maps/place/Shop/@6.5,3.3,17z/data=!3m1!4b1!4m6!3d6.6018!4d3.3515")
    );
    expect(await findPlace("https://maps.app.goo.gl/abc123")).toMatchObject({ latitude: 6.6018, longitude: 3.3515 });
    google.mockResolvedValueOnce(to("https://www.google.com/maps/search/6.45,+3.39?entry=tts"));
    expect(await findPlace("https://maps.app.goo.gl/abc123")).toMatchObject({ latitude: 6.45, longitude: 3.39 });
    google.mockClear();
    expect(await findPlace("https://example.com/6.5,3.3/x")).toBeNull();
    expect(google).not.toHaveBeenCalled();
  });
  it("looks up an address, and rejects a whole city", async () => {
    expect(await findPlace("12 Admiralty Way 100%")).toMatchObject({ latitude: 6.4474, longitude: 3.4723 });
    google.mockResolvedValueOnce(Response.json(found(["locality", "political"])));
    expect(await findPlace("Lagos city")).toBeNull();
  });
  it("gives up quietly with no key or when Google is down", async () => {
    google.mockRejectedValueOnce(new Error("down"));
    expect(await findPlace("12 Admiralty Way")).toBeNull();
    setEnv({ GOOGLE_MAPS_API_KEY: "" });
    expect(await findPlace("12 Admiralty Way")).toBeNull();
  });
});

describe("order form", () => {
  async function submit(data: Record<string, string>) {
    const { token } = await createFlowSession({ waId, merchantId });
    const session = (await getValidFlowSession(token)) as WhatsAppFlowSession;
    session.state = { merchantId, items: [{ productId, name: "Cake", unitPriceKobo: 500_000, quantity: 1, lineKobo: 500_000 }] } as never;
    return resolveFlowScreen({ action: "data_exchange", screen: "DELIVERY", data, session, flowToken: token });
  }

  it("prices a typed address, then takes the courier choice", async () => {
    const step = await submit({ delivery_zone: "TYPED_PLACE", address: "12 Admiralty Way, Lekki" });
    expect(step.screen).toBe("DELIVERY");
    expect(step.data.error_message).toContain("Found: 12 Admiralty Way");
    expect((step.data.zones as Array<{ id: string }>).map((z) => z.id)).toEqual(["GIGL", "TYPED_PLACE"]);
    const review = await submit({ delivery_zone: "GIGL", address: "" });
    expect(review.screen).toBe("REVIEW");
    expect(review.data.summary).toContain("12 Admiralty Way");
    expect(review.data.total_label).toContain("8,500");
  });
  it("explains when the address can't be found", async () => {
    google.mockResolvedValue(Response.json({ status: "ZERO_RESULTS", results: [] }));
    const step = await submit({ delivery_zone: "TYPED_PLACE", address: "nowhere at all" });
    expect(step.data.error_message).toContain("couldn't find that address");
  });
  it("hides the typed option when there is no key", async () => {
    setEnv({ GOOGLE_MAPS_API_KEY: "" });
    const step = await submit({ delivery_zone: "nope", address: "" });
    expect(JSON.stringify(step.data.zones)).not.toContain("TYPED_PLACE");
  });
});

describe("chat order", () => {
  it("goes from typed address to a courier order with the map point saved", async () => {
    await say(null, "loc:type");
    expect(last().text).toContain("full address");
    await say("12 Admiralty Way, Lekki");
    expect(rowIds()).toContain("zone:GIGL");
    await say(null, "zone:GIGL");
    expect(last().text).toContain("8,500");
    await say(null, "confirm_order");
    const order = await prisma.order.findFirstOrThrow({ where: { merchantId } });
    expect(order).toMatchObject({
      deliveryZone: "GIG Logistics courier", deliveryFeeKobo: 350_000,
      deliveryLatitude: 6.4474, deliveryLongitude: 3.4723, deliveryAddress: "12 Admiralty Way, Lekki",
    });
  });
  it("shows the new total instead of ordering when the courier price moved", async () => {
    await prisma.order.deleteMany({ where: { merchantId } });
    await say(null, "loc:type");
    await say("12 Admiralty Way, Lekki");
    await say(null, "zone:GIGL");
    price.mockResolvedValue({ GrandTotal: 4000 } as never);
    await say(null, "confirm_order");
    expect(await prisma.order.count({ where: { merchantId } })).toBe(0);
    expect(last().text).toContain("9,000");
  });
  it("asks again when the address isn't found, and any tap cancels the question", async () => {
    google.mockResolvedValue(Response.json({ status: "ZERO_RESULTS" }));
    await say(null, "loc:type");
    await say("nowhere at all");
    expect(last().text).toContain("couldn't find");
    await say(null, "loc:request");
    expect(last().kind).toBe("location_request");
    const c = await prisma.conversation.findUniqueOrThrow({ where: { id: conversationId } });
    expect(c.pendingQuestion).toBeNull();
  });
});

describe("store location", () => {
  const save = (fields: Record<string, string>) => {
    vi.spyOn(scope, "getBranchContext").mockResolvedValue({ branchId: merchantId } as never);
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) form.set(k, v);
    return saveStoreLocationAction({ error: null, ok: false }, form);
  };
  it("saves the point, address and phone together", async () => {
    expect(await save({ location: "6.6018, 3.3515", address: "Ikeja", phone: "+234 803 123 4567" })).toEqual({ error: null, ok: true });
    expect(await prisma.merchant.findUniqueOrThrow({ where: { id: merchantId } })).toMatchObject({
      storeLatitude: 6.6018, storeLongitude: 3.3515, address: "Ikeja", phoneNumber: "+234 803 123 4567",
    });
    expect(cache.revalidatePath).toHaveBeenCalled();
  });
  it("finds the point from the address alone, and refuses bad input", async () => {
    expect((await save({ location: "", address: "12 Admiralty Way", phone: "" })).ok).toBe(true);
    google.mockResolvedValue(Response.json({ status: "ZERO_RESULTS" }));
    const unpinned = await save({ location: "", address: "Shoble Estate, Ijede Road", phone: "" });
    expect(unpinned).toMatchObject({ ok: true, note: expect.stringContaining("map") });
    expect(await prisma.merchant.findUniqueOrThrow({ where: { id: merchantId } })).toMatchObject({
      address: "Shoble Estate, Ijede Road", storeLatitude: null,
    });
    expect((await save({ location: "https://example.com/shop", address: "", phone: "" })).error).toContain("find that place");
    expect((await save({ location: "6.6, 3.3", address: "", phone: "call me" })).error).toContain("phone");
  });
});
