import { customerPaysFee } from "@/lib/payments/types";
import { formatNaira } from "@/lib/money";

/**
 * WhatsApp message builders. Uses WhatsApp text styling (*bold*, _italic_)
 * and emoji so replies read like a polished product, not a bot dump.
 */

export interface SummaryLine {
  name: string;
  variant: string | null;
  quantity: number;
  lineTotalKobo: number;
}

export interface SummaryInput {
  lines: SummaryLine[];
  deliveryLabel: string; // e.g. "Delivery to Yaba" or "Pickup (no delivery fee)"
  deliveryFeeKobo: number;
  totalKobo: number;
  deliveryAddress?: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
}

const RULE = "━━━━━━━━━━━━";

/** Light phone formatting for display: ensures a leading + on a bare number. */
function formatPhone(value: string): string {
  const trimmed = value.trim();
  if (/^\+/.test(trimmed)) return trimmed;
  return /^\d{6,}$/.test(trimmed) ? `+${trimmed}` : trimmed;
}

/** Builds the WhatsApp order-summary text shown before confirmation. */
export function buildOrderSummaryText(input: SummaryInput): string {
  const parts: string[] = ["🧾 *Your order*", ""];
  for (const line of input.lines) {
    parts.push(`*${line.quantity} × ${line.name}*`);
    if (line.variant) parts.push(`    ${line.variant}`);
    parts.push(`    ${formatNaira(line.lineTotalKobo)}`);
    parts.push("");
  }
  const isPickup = input.deliveryLabel.toLowerCase().startsWith("pickup");
  parts.push(`${isPickup ? "🏬" : "🛵"} ${input.deliveryLabel}`);
  if (!isPickup && input.deliveryAddress) {
    parts.push(`    📍 ${input.deliveryAddress}`);
  }
  parts.push(`    ${formatNaira(input.deliveryFeeKobo)}`);
  // Customer contact block — name + phone so the merchant can fulfil.
  const contact = [
    input.customerName ? `👤 ${input.customerName}` : null,
    input.customerPhone ? `📞 ${formatPhone(input.customerPhone)}` : null,
  ].filter((line): line is string => Boolean(line));
  if (contact.length) {
    parts.push("");
    parts.push(...contact);
  }
  parts.push(RULE);
  parts.push(`💰 *TOTAL: ${formatNaira(input.totalKobo)}*`);
  parts.push("");
  parts.push("Is this right?");
  return parts.join("\n");
}

export function buildPaymentLinkText(
  totalKobo: number,
  reference: string,
  checkoutUrl: string,
  provider?: string | null,
  serviceFeeKobo = 0
): string {
  return [
    `✅ Order *${reference}* confirmed`,
    "",
    ...(serviceFeeKobo > 0
      ? [
          `Order: ${formatNaira(totalKobo)}`,
          `Service fee: ${formatNaira(serviceFeeKobo)}`,
        ]
      : []),
    `💰 To pay: *${formatNaira(totalKobo + serviceFeeKobo)}*`,
    ...(customerPaysFee(provider)
      ? ["_A small payment processing fee is added at checkout._"]
      : []),
    "",
    "Pay securely here:",
    checkoutUrl,
    "",
    "_No screenshot needed. We'll send your receipt here once you've paid._",
  ].join("\n");
}

export function buildReceiptText(receiptUrl: string, reference: string): string {
  return [
    `🎉 *Payment received* for order *${reference}*`,
    "",
    "Your receipt:",
    receiptUrl,
    "",
    "Thank you!",
  ].join("\n");
}

export const SCREENSHOT_POLICY_TEXT = [
  "We don't need screenshots. We check every payment ourselves.",
  "",
  "Checking yours now…",
].join("\n");

/** `ownNumber`: the chat is on a store's own number, so there is no other store. */
export function helpText(ownNumber: boolean): string {
  return HELP_LINES.filter((line) => !ownNumber || !line.startsWith("*stores*")).join("\n");
}

const HELP_LINES = [
  "Just type what you want, like _2 black polo shirts, large, deliver to Yaba_.",
  "",
  "Or reply with:",
  "*menu* to see products",
  "*search <name>* to find a product",
  "*cart* to see your order",
  "*my orders* for past orders",
  "*check payment* for payment status",
  "*cancel* to cancel your order",
  "*stores* to change store",
  "*human* to talk to a person",
];
