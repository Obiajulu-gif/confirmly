import "server-only";
import { defer } from "@/lib/defer";
import { prewarmProductImages } from "@/lib/ai/product-image-prewarm";
import { prisma } from "@/lib/db";
import {
  DISTANCE_ZONE_ID,
  isValidPoint,
  quoteDistanceDelivery,
} from "@/lib/orders/distance-delivery";
import { env, isDemoMode } from "@/lib/env";
import { GIGL_ZONE_ID } from "@/lib/gigl/map";
import { quoteCourierForCustomer } from "@/lib/gigl/service";
import { logger } from "@/lib/logger";
import { formatNaira } from "@/lib/money";
import { EMPTY_DRAFT, type Draft } from "@/lib/orders/draft";
import { presentFlowOrder } from "@/lib/orders/engine";
import { scoreMatch, searchScore } from "@/lib/orders/matching";
import {
  sendButtons,
  sendImageByUrl,
  sendList,
  sendText,
  type ListRow,
} from "@/lib/whatsapp/client";
import { maybeSendOrderFlow } from "@/lib/whatsapp/flow";
import {
  completeFlowSession,
  hashFlowToken,
  readFlowState,
} from "@/lib/whatsapp/flow-session";
import { currentWaCreds, storeScope } from "@/lib/whatsapp/context";
import { onlyStoreOnThisNumber } from "@/lib/whatsapp/credentials";
import type { ParsedInboundMessage } from "@/lib/whatsapp/types";

const DIRECTORY_COMMAND =
  /^(hi|hello|hey|shop|shops|store|stores|browse|menu|order|i want to buy|i want to order|change store|switch store)[.!?]?$/i;

/** "search polo", "find ada styles", "look for hoodie". */
const SEARCH_COMMAND = /^(?:search|find|look for)\s+(.{2,60})$/i;

/** "track", "track CFM-1234" — courier shipment status in the chat. */
const TRACK_COMMAND = /^track(?:\s+(.{2,40}))?[.!?]?$/i;

const SEARCH_THRESHOLD = 0.5;

export interface CommerceMenuResult {
  handled: boolean;
  forwardedMessage?: ParsedInboundMessage;
}

type StoreContext = {
  merchant: {
    id: string;
    name: string;
    category: string | null;
    storeCode: string;
  };
  customerId: string;
  conversationId: string;
};

function encodeLabel(value: string): string {
  return Buffer.from(value, "utf8").toString("base64url");
}

function decodeLabel(value: string): string | null {
  try {
    return Buffer.from(value, "base64url").toString("utf8").slice(0, 80);
  } catch {
    return null;
  }
}

async function sendStoreDirectory(waId: string): Promise<void> {
  const stores = await prisma.merchant.findMany({
    where: storeScope(),
    orderBy: { name: "asc" },
    take: 10,
    select: {
      id: true,
      name: true,
      category: true,
      storeCode: true,
      description: true,
    },
  });

  if (!stores.length) {
    await sendText(waId, "No stores are open yet. Please check back soon.");
    return;
  }

  await sendList(
    waId,
    currentWaCreds()?.businessId
      ? "Welcome! Choose a branch to start."
      : 'Welcome to Confirmly. Choose a store, or type "find <name>".',
    "Browse stores",
    stores.map((store) => ({
      id: `store:${store.id}`,
      title: store.name,
      description: `${store.category ?? "General store"} · ${store.description ?? store.storeCode}`,
    }))
  );
  logger.info("whatsapp store directory sent", { storeCount: stores.length });
}

/**
 * The ordering entry point. Launches the native WhatsApp Flow when it is
 * configured and healthy; otherwise falls back to the interactive store
 * directory — the exact behaviour from before the Flow existed.
 */
async function presentOrderEntry(waId: string): Promise<void> {
  if (await maybeSendOrderFlow(waId)) return;
  await sendStoreDirectory(waId);
}

/** Ranks active stores against a free-text query (name / category / code). */
async function searchStores(query: string) {
  const stores = await prisma.merchant.findMany({
    where: storeScope(),
    select: {
      id: true,
      name: true,
      category: true,
      storeCode: true,
      description: true,
    },
  });
  return stores
    .map((store) => ({
      store,
      score: Math.max(
        searchScore(query, store.name),
        searchScore(query, store.category ?? ""),
        searchScore(query, store.storeCode)
      ),
    }))
    .filter((entry) => entry.score >= SEARCH_THRESHOLD)
    .sort((a, b) => b.score - a.score)
    .slice(0, 9)
    .map((entry) => entry.store);
}

/** Interactive list of stores matching a query (WhatsApp 10-row cap safe). */
async function sendStoreSearchResults(
  waId: string,
  query: string
): Promise<void> {
  const stores = await searchStores(query);
  if (!stores.length) {
    await sendText(
      waId,
      `No stores match "${query}". Reply "stores" to see all stores.`
    );
    return;
  }
  await sendList(
    waId,
    `Stores matching "${query}":`,
    "Choose store",
    stores.map((store) => ({
      id: `store:${store.id}`,
      title: store.name.slice(0, 24),
      description: `${store.category ?? "Store"} · ${store.storeCode}`,
    }))
  );
  logger.info("whatsapp store search sent", {
    query: query.slice(0, 40),
    matchCount: stores.length,
  });
}

/** Ranks a store's in-stock products against a query and lists the matches. */
async function sendProductSearchResults(
  waId: string,
  context: StoreContext,
  query: string
): Promise<void> {
  const products = await prisma.product.findMany({
    where: {
      merchantId: context.merchant.id,
      active: true,
      stockQuantity: { gt: 0 },
    },
    select: {
      id: true,
      name: true,
      description: true,
      priceKobo: true,
      aliases: true,
      category: true,
    },
  });
  const matches = products
    .map((product) => ({
      product,
      score: Math.max(
        searchScore(query, product.name),
        searchScore(query, product.category ?? ""),
        ...product.aliases.map((alias) => searchScore(query, alias))
      ),
    }))
    .filter((entry) => entry.score >= SEARCH_THRESHOLD)
    .sort((a, b) => b.score - a.score)
    .slice(0, 9)
    .map((entry) => entry.product);

  if (!matches.length) {
    await sendText(
      waId,
      `No products match "${query}" in ${context.merchant.name}. Reply MENU to see everything.`
    );
    return;
  }
  await sendList(
    waId,
    `Products matching "${query}":`,
    "Choose product",
    [
      ...matches.map((product) => ({
        id: `commerce:product:${product.id}`,
        title: product.name.slice(0, 24),
        description: `${formatNaira(product.priceKobo)}${product.description ? ` · ${product.description}` : ""}`,
      })),
      { id: "commerce:menu", title: "Back" },
    ].slice(0, 10)
  );
  logger.info("whatsapp product search sent", {
    merchantId: context.merchant.id,
    query: query.slice(0, 40),
    matchCount: matches.length,
  });
}

async function upsertStoreContext(
  message: ParsedInboundMessage,
  merchantId: string,
  // False when the customer didn't pick the store: the message itself is still
  // to be handled, and recording it here would make the engine see a repeat.
  picked = true
): Promise<StoreContext | null> {
  const merchant = await prisma.merchant.findFirst({
    where: { id: merchantId, ...storeScope() },
    select: { id: true, name: true, category: true, storeCode: true },
  });
  if (!merchant) return null;

  await prisma.waSession.upsert({
    where: { waId: message.from },
    update: {
      activeMerchantId: merchant.id,
      ...(message.profileName ? { profileName: message.profileName } : {}),
    },
    create: {
      waId: message.from,
      activeMerchantId: merchant.id,
      profileName: message.profileName,
    },
  });

  const customer = await prisma.customer.upsert({
    where: {
      merchantId_waId: { merchantId: merchant.id, waId: message.from },
    },
    update: message.profileName ? { name: message.profileName } : {},
    create: {
      merchantId: merchant.id,
      waId: message.from,
      phoneNumber: message.from,
      name: message.profileName,
    },
  });

  const conversation = await prisma.conversation.upsert({
    where: {
      merchantId_customerId_channel: {
        merchantId: merchant.id,
        customerId: customer.id,
        channel: "whatsapp",
      },
    },
    // Selecting a store from the directory is always a self-serve action, so
    // resume automation and clear any stale pending question.
    update: {
      lastInboundAt: message.timestamp,
      ...(picked ? { automationMode: "AUTO", pendingQuestion: null } : {}),
    },
    create: {
      merchantId: merchant.id,
      customerId: customer.id,
      channel: "whatsapp",
      state: "NEW",
      lastInboundAt: message.timestamp,
    },
  });

  if (!picked) {
    return { merchant, customerId: customer.id, conversationId: conversation.id };
  }

  await prisma.whatsAppMessage
    .create({
      data: {
        providerMessageId: message.providerMessageId,
        merchantId: merchant.id,
        customerId: customer.id,
        conversationId: conversation.id,
        direction: "INBOUND",
        type:
          message.kind === "button_reply" ? "BUTTON_REPLY" : "LIST_REPLY",
        textBody: message.text,
        payload: {
          kind: message.kind,
          interactiveId: message.interactiveId,
        },
        status: "RECEIVED",
        providerTimestamp: message.timestamp,
      },
    })
    .catch(() => undefined);

  await prisma.auditEvent.create({
    data: {
      merchantId: merchant.id,
      conversationId: conversation.id,
      event: "Store selected from WhatsApp directory",
      actor: "CUSTOMER",
      metadata: { storeCode: merchant.storeCode },
    },
  });

  return {
    merchant,
    customerId: customer.id,
    conversationId: conversation.id,
  };
}

async function contextForWaId(waId: string): Promise<StoreContext | null> {
  const session = await prisma.waSession.findUnique({ where: { waId } });
  if (!session?.activeMerchantId) return null;

  const merchant = await prisma.merchant.findFirst({
    where: { id: session.activeMerchantId, ...storeScope() },
    select: { id: true, name: true, category: true, storeCode: true },
  });
  if (!merchant) return null;

  const customer = await prisma.customer.findUnique({
    where: { merchantId_waId: { merchantId: merchant.id, waId } },
  });
  if (!customer) return null;

  const conversation = await prisma.conversation.findUnique({
    where: {
      merchantId_customerId_channel: {
        merchantId: merchant.id,
        customerId: customer.id,
        channel: "whatsapp",
      },
    },
  });
  if (!conversation) return null;

  return {
    merchant,
    customerId: customer.id,
    conversationId: conversation.id,
  };
}

/** "Change store" row; nothing on a number that has only one store. */
async function changeStoreRow(): Promise<ListRow[]> {
  if (await onlyStoreOnThisNumber()) return [];
  return [
    {
      id: "commerce:change_store",
      title: currentWaCreds()?.businessId ? "Change branch" : "Change store",
    },
  ];
}

async function sendCatalogue(
  waId: string,
  context: StoreContext
): Promise<void> {
  // Prefer the native ordering Flow, opened straight on this store's
  // catalogue. Falls back to the interactive list below when the Flow is
  // disabled, the store has nothing in stock, or the send fails.
  if (
    await maybeSendOrderFlow(waId, {
      merchantId: context.merchant.id,
      storeName: context.merchant.name,
    })
  ) {
    return;
  }
  // Backfill a missing product image in the background as customers browse —
  // never blocks the WhatsApp response.
  defer(() =>
    prewarmProductImages({
      merchantId: context.merchant.id,
      limit: 1,
      autoApprove: true,
      maxAttempts: 1,
      timeoutMs: 40_000,
      maxRuntimeMs: 50_000,
    }).then(() => undefined)
  );
  const products = await prisma.product.findMany({
    where: {
      merchantId: context.merchant.id,
      active: true,
      stockQuantity: { gt: 0 },
    },
    orderBy: [{ category: "asc" }, { name: "asc" }],
    select: { id: true, name: true, category: true },
  });

  if (!products.length) {
    await sendList(
      waId,
      `${context.merchant.name} has no available products right now.`,
      "Choose action",
      [
        ...(await changeStoreRow()),
        { id: "talk_merchant", title: "Talk to the store" },
      ]
    );
    return;
  }

  const categories = [
    ...new Set(
      products
        .map((product) => product.category?.trim())
        .filter((category): category is string => Boolean(category))
    ),
  ].sort((a, b) => a.localeCompare(b));

  const rows: ListRow[] = [
    {
      id: "commerce:all_products",
      title: "All products",
      description: `${products.length} available item${products.length === 1 ? "" : "s"}`,
    },
    {
      id: "commerce:search_prompt",
      title: "Search products",
      description: "Find an item by name",
    },
    ...categories.slice(0, 6).map((category) => ({
      id: `commerce:category:${encodeLabel(category)}`,
      title: category,
      description: `${products.filter((product) => product.category === category).length} products`,
    })),
    ...(await changeStoreRow()),
  ];

  await sendList(
    waId,
    `${context.merchant.name}: choose a category.`,
    "View products",
    rows.slice(0, 10)
  );
  logger.info("whatsapp catalogue menu sent", {
    merchantId: context.merchant.id,
    productCount: products.length,
  });
}

async function sendProducts(
  waId: string,
  context: StoreContext,
  category: string | null
): Promise<void> {
  const products = await prisma.product.findMany({
    where: {
      merchantId: context.merchant.id,
      active: true,
      stockQuantity: { gt: 0 },
      ...(category ? { category } : {}),
    },
    orderBy: { name: "asc" },
    take: 9,
    select: {
      id: true,
      name: true,
      description: true,
      priceKobo: true,
    },
  });

  if (!products.length) {
    await sendText(
      waId,
      "Nothing available there. Reply MENU to see products."
    );
    return;
  }

  await sendList(
    waId,
    category
      ? `Choose a product from ${category}.`
      : `Choose a product from ${context.merchant.name}.`,
    "Choose product",
    [
      ...products.map((product) => ({
        id: `commerce:product:${product.id}`,
        title: product.name,
        description: `${formatNaira(product.priceKobo)}${product.description ? ` · ${product.description}` : ""}`,
      })),
      { id: "commerce:menu", title: "Back" },
    ].slice(0, 10)
  );
}

async function sendLocationOptions(
  waId: string,
  context: StoreContext,
  message: ParsedInboundMessage
): Promise<void> {
  const pin = message.location;
  const label = [pin?.name, pin?.address].filter(Boolean).join(", ").trim();

  // Remember the pin: distance pricing (chat and order form) reads it back
  // server-side, so the fee never comes from the chat itself.
  if (pin && isValidPoint(pin)) {
    await prisma.customer
      .update({
        where: { id: context.customerId },
        data: {
          lastLatitude: pin.latitude,
          lastLongitude: pin.longitude,
          lastLocationLabel: label ? label.slice(0, 200) : null,
          lastLocationAt: new Date(),
        },
      })
      .catch(() => {});
  }

  const [zones, pricing] = await Promise.all([
    prisma.deliveryZone.findMany({
      where: { merchantId: context.merchant.id, active: true },
      orderBy: { feeKobo: "asc" },
    }),
    prisma.merchant.findUnique({
      where: { id: context.merchant.id },
      select: {
        storeLatitude: true,
        storeLongitude: true,
        deliveryBaseFeeKobo: true,
        deliveryPerKmKobo: true,
        deliveryMaxKm: true,
      },
    }),
  ]);
  const quote = pricing ? quoteDistanceDelivery(pricing, pin ?? null) : null;
  const courier = pin
    ? await quoteCourierForCustomer(context.merchant.id, context.customerId)
    : null;

  const pickup = zones.find((zone) => zone.name.toLowerCase() === "pickup");
  const deliveryZones = zones.filter(
    (zone) => zone.name.toLowerCase() !== "pickup"
  );
  const ranked = deliveryZones
    .map((zone) => ({
      zone,
      score: label
        ? Math.max(
            scoreMatch(label, zone.name),
            ...zone.aliases.map((alias) => scoreMatch(label, alias))
          )
        : 0,
    }))
    .sort((a, b) => b.score - a.score || a.zone.feeKobo - b.zone.feeKobo);
  const positive = ranked.filter((entry) => entry.score > 0).slice(0, 3);
  const suggestions = (positive.length ? positive : ranked.slice(0, 3)).map(
    (entry) => entry.zone
  );

  const distanceRow = quote?.ok
    ? [
        {
          id: `zone:${DISTANCE_ZONE_ID}`,
          title: "📍 This location",
          description: `${quote.km.toFixed(1)} km · ${formatNaira(quote.feeKobo)} delivery`,
        },
      ]
    : [];

  const courierRow = courier
    ? [
        {
          id: `zone:${GIGL_ZONE_ID}`,
          title: "🚚 GIG Logistics",
          description: `About ${formatNaira(courier.feeKobo)}`,
        },
      ]
    : [];

  if (!distanceRow.length && !courierRow.length && !suggestions.length && !pickup) {
    await sendText(
      waId,
      quote && !quote.ok && quote.reason === "out_of_range"
        ? `That location is ${quote.km?.toFixed(1)} km away, which is too far for this store. Reply AGENT to talk to them.`
        : "This store hasn't set delivery areas yet. Reply AGENT to talk to them."
    );
    return;
  }

  const intro = quote?.ok
    ? `Delivery here is ${formatNaira(quote.feeKobo)} (about ${quote.km.toFixed(1)} km). Tap *This location*, or choose an area.`
    : quote && !quote.ok && quote.reason === "out_of_range"
      ? `That's ${quote.km?.toFixed(1)} km away, which is too far for this store. Choose an area or pickup.`
      : courier
        ? "Got your location. How should we deliver?"
        : "Got your location. Choose the closest area.";

  await sendList(waId, intro, "Choose delivery", [
    ...distanceRow,
    ...courierRow,
    ...suggestions.map((zone) => ({
      id: `zone:${zone.id}`,
      title: zone.name,
      description: formatNaira(zone.feeKobo),
    })),
    ...(pickup
      ? [
          {
            id: "delivery:PICKUP",
            title: "Store pickup",
            description: formatNaira(pickup.feeKobo),
          },
        ]
      : []),
    { id: "talk_merchant", title: "Talk to the store" },
  ].slice(0, 10));
}

/**
 * Replies with the courier status of the customer's most recent booked
 * shipment (or a specific order ref). Refreshes GIGL tracking best-effort.
 */
async function handleTrack(waId: string, ref: string | null): Promise<void> {
  const businessId = currentWaCreds()?.businessId;
  const order = await prisma.order.findFirst({
    where: {
      customer: { waId },
      ...(businessId ? { merchant: { businessId } } : {}),
      shipment: { isNot: null },
      ...(ref ? { reference: { equals: ref, mode: "insensitive" } } : {}),
    },
    orderBy: { createdAt: "desc" },
    include: { shipment: true },
  });
  if (!order?.shipment?.waybill) {
    await sendText(
      waId,
      ref
        ? `No courier shipment found for "${ref}".`
        : "No courier shipment booked yet. Once your order ships, its tracking number shows up here."
    );
    return;
  }
  let status: string = order.shipment.status;
  try {
    const { refreshShipmentTracking } = await import("@/lib/gigl/service");
    status = (await refreshShipmentTracking(order.shipment.id)).status;
  } catch {
    // Keep the last-known status if the refresh call fails.
  }
  await sendText(
    waId,
    `📦 Order ${order.reference}\nCourier: GIG Logistics\nWaybill: ${order.shipment.waybill}\nStatus: ${status.replace(/_/g, " ").toLowerCase()}`
  );
}

async function productForSelection(productId: string, context: StoreContext) {
  return prisma.product.findFirst({
    where: {
      id: productId,
      merchantId: context.merchant.id,
      active: true,
      stockQuantity: { gt: 0 },
    },
    include: { variants: true },
  });
}

function productDetails(product: {
  name: string;
  description: string | null;
  priceKobo: number;
  stockQuantity: number;
  variants: Array<{ colour: string | null; size: string | null }>;
}) {
  const colours = [
    ...new Set(
      product.variants
        .map((variant) => variant.colour)
        .filter((value): value is string => Boolean(value))
    ),
  ];
  const sizes = [
    ...new Set(
      product.variants
        .map((variant) => variant.size)
        .filter((value): value is string => Boolean(value))
    ),
  ];
  return {
    text: [
      `*${product.name}*`,
      formatNaira(product.priceKobo),
      [colours.join(", "), sizes.join(", ")].filter(Boolean).join(" · "),
      `${product.stockQuantity} in stock`,
      product.description ?? "",
    ]
      .filter(Boolean)
      .join("\n"),
  };
}

async function previewProductSelection(
  message: ParsedInboundMessage,
  productId: string,
  context: StoreContext
): Promise<CommerceMenuResult> {
  const product = await productForSelection(productId, context);
  if (!product) {
    await sendText(
      message.from,
      "That product is no longer available. Reply MENU to see products."
    );
    return { handled: true };
  }

  const details = productDetails(product);
  const allowGenerated =
    product.imageSource !== "AI_GENERATED" ||
    Boolean(product.imageApprovedAt) ||
    env().ALLOW_UNAPPROVED_AI_PRODUCT_IMAGES;
  const disclosure =
    product.imageSource === "AI_GENERATED"
      ? "AI-made picture. The real item may look different."
      : product.imageSource === "MERCHANT_UPLOAD"
        ? "Photo from the store."
        : product.imageSource === "EXTERNAL_URL"
          ? "Photo from the store."
          : "";

  let imageSent = false;
  if (product.imageUrl && allowGenerated) {
    try {
      await sendImageByUrl(message.from, {
        imageUrl: product.imageUrl,
        caption: [details.text, disclosure].filter(Boolean).join("\n\n"),
      });
      imageSent = true;
      logger.info("product image sent on WhatsApp", {
        merchantId: context.merchant.id,
        productId: product.id,
        source: product.imageSource,
      });
    } catch (error) {
      logger.warn("product image send failed; continuing with text", {
        merchantId: context.merchant.id,
        productId: product.id,
        reason: error instanceof Error ? error.message : "unknown",
      });
    }
  }

  if (!imageSent) {
    await sendText(message.from, `${details.text}\n\nNo photo yet.`);
  }

  await sendButtons(message.from, "What would you like to do?", [
    { id: `commerce:add:${product.id}:1`, title: "Add 1 to order" },
    { id: `commerce:quantity:${product.id}`, title: "Choose quantity" },
    { id: "commerce:products_back", title: "Back" },
  ]);
  return { handled: true };
}

async function forwardProductQuantity(
  message: ParsedInboundMessage,
  productId: string,
  quantity: number,
  context: StoreContext
): Promise<CommerceMenuResult> {
  const product = await productForSelection(productId, context);
  if (
    !product ||
    quantity < 1 ||
    quantity > Math.min(10, product.stockQuantity)
  ) {
    await sendText(
      message.from,
      "That product or quantity is no longer available. Reply MENU to see products."
    );
    return { handled: true };
  }
  return {
    handled: false,
    forwardedMessage: {
      ...message,
      // A fresh synthetic id: the catalogue selection and the order it
      // triggers are distinct events, so the engine's duplicate guard can
      // never drop the forwarded order.
      providerMessageId: `${message.providerMessageId}:order:${productId}:${quantity}`,
      kind: "text",
      text: `I want ${quantity} ${product.name}`,
      interactiveId: null,
      location: null,
      flowResponse: null,
      rawType: "interactive.product_selection",
    },
  };
}

async function sendQuantityOptions(
  message: ParsedInboundMessage,
  productId: string,
  context: StoreContext
): Promise<void> {
  const product = await productForSelection(productId, context);
  if (!product) {
    await sendText(message.from, "That product is no longer available.");
    return;
  }
  const maximum = Math.min(9, product.stockQuantity);
  await sendList(
    message.from,
    `How many ${product.name}?`,
    "Choose quantity",
    [
      ...Array.from({ length: maximum }, (_, index) => ({
        id: `commerce:qty:${product.id}:${index + 1}`,
        title: `${index + 1}`,
        description: `${index + 1} × ${formatNaira(product.priceKobo)}`,
      })),
      { id: "commerce:products_back", title: "Back" },
    ].slice(0, 10)
  );
}

/**
 * Completion of the native ordering Flow. The submitted payload carries only a
 * flow_token — every price, quantity, variant and delivery value was resolved
 * server-side by the data-exchange endpoint and stored on the session, so we
 * rebuild the order from PostgreSQL and hand it to the existing engine (which
 * re-grounds it against the catalogue and drives the unchanged payment path).
 */
async function handleFlowReply(
  message: ParsedInboundMessage
): Promise<CommerceMenuResult> {
  const response = message.flowResponse;
  const token =
    response && typeof response.flow_token === "string"
      ? response.flow_token
      : "";
  if (!token) {
    await sendText(
      message.from,
      "That form wasn't complete. Reply MENU to try again."
    );
    return { handled: true };
  }

  const session = await prisma.whatsAppFlowSession.findUnique({
    where: { tokenHash: hashFlowToken(token) },
  });
  if (session?.completedAt && readFlowState(session).orderRef) {
    // The order was already placed inside the Flow (REVIEW → Confirm) and the
    // payment link is already in this chat — the "Done" tap is a no-op.
    return { handled: true };
  }
  if (!session || session.completedAt) {
    await sendText(
      message.from,
      "That form has expired or was already sent. Reply MENU to start again."
    );
    return { handled: true };
  }

  const state = readFlowState(session);
  const items = state.items ?? [];
  if (!state.merchantId || !items.length) {
    await sendText(
      message.from,
      "Please open the form again and finish your order."
    );
    return { handled: true };
  }

  // Consume the session so a replayed token cannot re-submit the same order.
  await completeFlowSession(session.id);

  const context = await upsertStoreContext(message, state.merchantId);
  if (!context) {
    await sendText(
      message.from,
      "That store is no longer available. Reply STORES to choose another."
    );
    return { handled: true };
  }

  // Build a fully server-resolved, matched draft straight from the cart — no
  // English-sentence round-trip through the AI. The engine re-grounds it
  // against the catalogue and drives the unchanged summary → confirm → payment
  // path (prices and stock are re-checked from PostgreSQL there).
  const isPickup = (state.deliveryZoneName ?? "").toLowerCase().includes("pickup");
  const draft: Draft = {
    ...EMPTY_DRAFT,
    items: items.map((item) => ({
      searchTerm: item.name,
      quantity: item.quantity,
      size: item.size,
      colour: item.colour,
      status: "matched" as const,
      productId: item.productId,
      productName: item.name,
      variantId: item.variantId,
      variantLabel: item.variantLabel,
      unitPriceKobo: item.unitPriceKobo,
      alternatives: [],
    })),
    deliveryMethod: isPickup ? "PICKUP" : "DELIVERY",
    deliveryArea: isPickup ? null : state.deliveryZoneName ?? null,
    deliveryZoneId: state.deliveryZoneId ?? null,
    deliveryZoneName: state.deliveryZoneName ?? null,
    deliveryFeeKobo: state.deliveryFeeKobo ?? null,
    deliveryAddress: isPickup ? null : state.address ?? null,
    notes: null,
  };

  logger.info("whatsapp Flow order submitted", {
    merchantId: context.merchant.id,
    items: draft.items.length,
  });

  await presentFlowOrder(context.merchant.id, message, draft);
  return { handled: true };
}

/**
 * Handles deterministic store/category/product navigation before the AI order
 * engine. Returns a rewritten text message when a product or Flow submission
 * should continue through the existing catalogue-grounded engine.
 */
export async function preprocessCommerceMessage(
  message: ParsedInboundMessage
): Promise<CommerceMenuResult> {
  if (isDemoMode()) return { handled: false };

  if (message.kind === "flow_reply") {
    return handleFlowReply(message);
  }

  const interactiveId = message.interactiveId ?? "";
  if (
    interactiveId.startsWith("store:") ||
    interactiveId.startsWith("store_select:")
  ) {
    const merchantId = interactiveId.includes("store_select:")
      ? interactiveId.slice("store_select:".length)
      : interactiveId.slice("store:".length);
    const context = await upsertStoreContext(message, merchantId);
    if (!context) {
      await sendText(
        message.from,
        "That store is no longer available. Choose another store below."
      );
      await sendStoreDirectory(message.from);
      return { handled: true };
    }
    await sendCatalogue(message.from, context);
    return { handled: true };
  }

  if (interactiveId === "commerce:change_store") {
    await prisma.waSession.upsert({
      where: { waId: message.from },
      update: { activeMerchantId: null },
      create: { waId: message.from },
    });
    await presentOrderEntry(message.from);
    return { handled: true };
  }

  let context = await contextForWaId(message.from);
  if (!context) {
    const only = await onlyStoreOnThisNumber();
    if (only) context = await upsertStoreContext(message, only.id, false);
  }

  if (interactiveId === "commerce:menu") {
    if (context) await sendCatalogue(message.from, context);
    else await sendStoreDirectory(message.from);
    return { handled: true };
  }

  if (interactiveId === "commerce:all_products") {
    if (context) await sendProducts(message.from, context, null);
    else await sendStoreDirectory(message.from);
    return { handled: true };
  }

  if (interactiveId === "commerce:search_prompt") {
    if (context) {
      await sendText(
        message.from,
        `To search ${context.merchant.name}, type: *search <product name>*\n\ne.g. "search polo" or "find hoodie".`
      );
    } else {
      await sendStoreDirectory(message.from);
    }
    return { handled: true };
  }

  if (interactiveId.startsWith("commerce:category:")) {
    if (!context) {
      await sendStoreDirectory(message.from);
      return { handled: true };
    }
    const category = decodeLabel(
      interactiveId.slice("commerce:category:".length)
    );
    if (!category) {
      await sendCatalogue(message.from, context);
      return { handled: true };
    }
    await sendProducts(message.from, context, category);
    return { handled: true };
  }

  if (interactiveId === "commerce:products_back") {
    if (context) await sendProducts(message.from, context, null);
    else await sendStoreDirectory(message.from);
    return { handled: true };
  }

  if (interactiveId.startsWith("commerce:add:")) {
    if (!context) {
      await sendStoreDirectory(message.from);
      return { handled: true };
    }
    const parts = interactiveId.split(":");
    return forwardProductQuantity(
      message,
      parts[2] ?? "",
      Number(parts[3] ?? 1),
      context
    );
  }

  if (interactiveId.startsWith("commerce:quantity:")) {
    if (!context) {
      await sendStoreDirectory(message.from);
      return { handled: true };
    }
    await sendQuantityOptions(
      message,
      interactiveId.slice("commerce:quantity:".length),
      context
    );
    return { handled: true };
  }

  if (interactiveId.startsWith("commerce:qty:")) {
    if (!context) {
      await sendStoreDirectory(message.from);
      return { handled: true };
    }
    const parts = interactiveId.split(":");
    return forwardProductQuantity(
      message,
      parts[2] ?? "",
      Number(parts[3] ?? 0),
      context
    );
  }

  if (interactiveId.startsWith("commerce:product:")) {
    if (!context) {
      await sendStoreDirectory(message.from);
      return { handled: true };
    }
    return previewProductSelection(
      message,
      interactiveId.slice("commerce:product:".length),
      context
    );
  }

  if (message.kind === "location") {
    if (!context) await sendStoreDirectory(message.from);
    else await sendLocationOptions(message.from, context, message);
    return { handled: true };
  }

  const text = message.text?.trim() ?? "";

  // Courier tracking: "track" (latest shipment) or "track <order ref>".
  const trackMatch = text.match(TRACK_COMMAND);
  if (trackMatch) {
    await handleTrack(message.from, trackMatch[1]?.trim() || null);
    return { handled: true };
  }

  // Explicit search: products when inside a store, stores otherwise.
  const searchMatch = text.match(SEARCH_COMMAND);
  if (searchMatch?.[1]) {
    const query = searchMatch[1].trim();
    if (context) {
      await sendProductSearchResults(message.from, context, query);
    } else {
      await sendStoreSearchResults(message.from, query);
    }
    return { handled: true };
  }

  if (DIRECTORY_COMMAND.test(text)) {
    if (context && !/^(stores|shops|store|change store|switch store)[.!?]?$/i.test(text)) {
      await sendCatalogue(message.from, context);
    } else {
      await presentOrderEntry(message.from);
    }
    return { handled: true };
  }

  // No active store and free text that isn't a greeting: try to match it to a
  // store by name. Only claims the message when there ARE matches — otherwise
  // it falls through to the engine's welcome + full store list.
  if (!context && text && text.length >= 2 && text.split(/\s+/).length <= 5) {
    const stores = await searchStores(text);
    if (stores.length) {
      await sendStoreSearchResults(message.from, text);
      return { handled: true };
    }
  }

  return { handled: false };
}
