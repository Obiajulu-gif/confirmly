import "server-only";
import { prisma } from "@/lib/db";
import { env, isDemoMode } from "@/lib/env";
import { logger } from "@/lib/logger";
import { nairaAmountToKobo } from "@/lib/money";
import { generateInvoiceReference } from "@/lib/references";
import { createPayment as monnifyCreatePayment } from "@/lib/monnify/client";
import { activeGateway, verifyWithGateway } from "@/lib/payments/gateway";
import type { VerifiedTransaction } from "@/lib/payments/types";
import { buildIncomeSplitConfig, type IncomeSplit } from "@/lib/monnify/checkout";
import { platformFeeKobo } from "@/lib/payments/fees";
import { AUDIT, recordAudit } from "@/lib/orders/audit";
import { issueReceipt, receiptUrl } from "@/lib/receipts";
import type { Payment, PaymentState, Prisma } from "@prisma/client";

/**
 * The ONLY code path that can mark an order PAID is
 * `applyVerifiedTransaction`, and it exclusively consumes a transaction that
 * was verified server-to-server with the payment provider (Monnify or Kora).
 * Webhook payloads, browser redirects, screenshots and success pages never
 * change payment state.
 */

// --- Payment creation -----------------------------------------------------------

/** Raised when the merchant's settlement profile blocks checkout. */
export class CheckoutBlockedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CheckoutBlockedError";
  }
}

export async function createPaymentForOrder(orderId: string): Promise<{
  payment: Payment;
  checkoutUrl: string | null;
  virtualAccount: Record<string, unknown> | null;
}> {
  const order = await prisma.order.findUniqueOrThrow({
    where: { id: orderId },
    include: { customer: true, merchant: true, payment: true },
  });
  if (order.state === "PAID" || order.state === "COMPLETED") {
    throw new Error("order is already paid");
  }

  const attempt = (order.payment?.attempt ?? 0) + 1;
  const invoiceReference = generateInvoiceReference(order.reference, attempt);

  if (isDemoMode()) {
    // Clearly-labelled demo fallback: no provider call, no real payment.
    const payment = await upsertPaymentRow(order.id, {
      provider: "DEMO",
      state: "PENDING",
      invoiceReference,
      attempt,
      expectedAmountKobo: order.totalKobo,
      checkoutUrl: `${env().APP_URL}/pay/${order.reference}`,
      sanitizedResponse: { mode: "demo", note: "Demo Mode — no real payment" },
    });
    await prisma.order.update({
      where: { id: order.id },
      data: { state: "PAYMENT_PENDING" },
    });
    await recordAudit({
      merchantId: order.merchantId,
      orderId: order.id,
      conversationId: order.conversationId,
      event: AUDIT.MONNIFY_INVOICE_CREATED,
      actor: "SYSTEM",
      metadata: { invoiceReference, attempt, mode: "demo" },
    });
    return { payment, checkoutUrl: payment.checkoutUrl, virtualAccount: null };
  }

  const customerName = order.customer.name ?? "WhatsApp Customer";
  const customerEmail =
    order.customer.email ?? `${order.customer.waId}@customers.confirmly.local`;
  const description = `Order ${order.reference} — ${order.merchant.name}`;
  const redirectUrl = `${env().APP_URL}/pay/${order.reference}`;

  if (activeGateway() === "KORA") {
    // Split on: Kora pays the merchant's bank directly and Confirmly keeps its
    // fee. Fallback: everything settles to the Confirmly Kora balance, the order
    // total is credited to the merchant's wallet, and it is paid out on
    // withdrawal. The customer pays the same amount either way.
    let splitRef = env().KORA_SPLIT_ENABLED
      ? await readyKoraSplitRef(order.merchantId)
      : null;
    const feeKobo = platformFeeKobo(order.totalKobo);
    const chargeKobo = order.totalKobo + feeKobo;
    const { initializeCharge, fallbackCustomerEmail, KoraError, KORA_SPLIT_NOT_ENABLED } =
      await import("@/lib/kora/client");
    const emailFromDomain = env().EMAIL_FROM?.match(/@([^>\s]+)/)?.[1];
    const charge = {
      invoiceReference,
      amountKobo: chargeKobo,
      customerName,
      // Kora rejects our internal `.local` placeholder address.
      customerEmail:
        order.customer.email ??
        fallbackCustomerEmail(
          order.customer.waId,
          env().PAYMENT_FALLBACK_EMAIL_DOMAIN ?? emailFromDomain
        ),
      description,
      redirectUrl,
      notificationUrl: `${env().APP_URL}/api/webhooks/kora`,
    };
    const created = await initializeCharge({
      ...charge,
      split: splitRef
        ? { accountRef: splitRef, shareKobo: order.totalKobo }
        : undefined,
    }).catch((err) => {
      // Our account can't split payments (yet): sell through the wallet instead
      // of losing the sale. Any other error still stops the checkout.
      if (!splitRef || !(err instanceof KoraError) || err.code !== KORA_SPLIT_NOT_ENABLED) {
        throw err;
      }
      logger.warn("kora splits are not enabled; using the wallet fallback", {
        orderId: order.id,
      });
      splitRef = null;
      return initializeCharge(charge);
    });
    const payment = await upsertPaymentRow(order.id, {
      provider: "KORA",
      state: "PENDING",
      invoiceReference,
      attempt,
      expectedAmountKobo: chargeKobo,
      checkoutUrl: created.checkoutUrl,
      sanitizedResponse: created.sanitizedResponse as Prisma.InputJsonValue,
      platformFeeKobo: feeKobo,
      koraSplitRef: splitRef,
    });
    await prisma.order.update({
      where: { id: order.id },
      data: { state: "PAYMENT_PENDING" },
    });
    await recordAudit({
      merchantId: order.merchantId,
      orderId: order.id,
      conversationId: order.conversationId,
      event: AUDIT.KORA_CHECKOUT_CREATED,
      actor: "SYSTEM",
      metadata: {
        invoiceReference,
        attempt,
        platformFeeKobo: feeKobo,
        paidTo: splitRef ?? "Confirmly wallet",
      },
    });
    // Customers get OUR pay page, not Kora's URL: reopening a paid Kora
    // checkout is a dead end ("Payment has already been completed"), while the
    // pay page shows PAID with the receipt. Its Pay button uses the Kora URL
    // stored on the payment.
    return { payment, checkoutUrl: redirectUrl, virtualAccount: null };
  }

  // Merchant routing decision — the subaccount code is loaded from the
  // ORDER-OWNED merchant's payment profile, never from any client input.
  const profile = await prisma.merchantPaymentProfile.findFirst({
    where: { merchantId: order.merchantId, active: true },
    orderBy: { createdAt: "desc" },
  });
  let incomeSplitConfig: IncomeSplit[] | undefined;
  let routedToPlatform = false;
  if (env().MONNIFY_SUBACCOUNT_ENABLED) {
    if (profile?.subaccountStatus === "ACTIVE" && profile.subAccountCode) {
      incomeSplitConfig = buildIncomeSplitConfig(
        profile.subAccountCode,
        profile.splitPercentage
      );
    } else {
      // Never fall back silently to the platform account when merchant
      // routing is expected — block the checkout instead.
      throw new CheckoutBlockedError(
        "This shop's settlement account isn't active yet, so checkout is paused. The merchant has been notified."
      );
    }
  } else {
    // Subaccount feature disabled: platform-account routing, clearly flagged
    // and surfaced with a warning in the dashboard.
    routedToPlatform = true;
  }

  const created = await monnifyCreatePayment({
    invoiceReference,
    amountKobo: order.totalKobo,
    customerName,
    customerEmail,
    description,
    redirectUrl,
    incomeSplitConfig,
  });

  const payment = await upsertPaymentRow(order.id, {
    provider: "MONNIFY",
    state: "PENDING",
    invoiceReference,
    attempt,
    expectedAmountKobo: order.totalKobo,
    transactionReference: created.transactionReference,
    checkoutUrl: created.checkoutUrl,
    virtualAccount: (created.virtualAccount ?? undefined) as
      | Prisma.InputJsonValue
      | undefined,
    sanitizedResponse: created.sanitizedResponse as Prisma.InputJsonValue,
    subAccountCodeSnapshot: incomeSplitConfig?.[0]?.subAccountCode ?? null,
    splitPercentageSnapshot: incomeSplitConfig?.[0]?.splitPercentage ?? null,
    routedToPlatform,
  });

  await prisma.order.update({
    where: { id: order.id },
    data: { state: "PAYMENT_PENDING" },
  });
  await recordAudit({
    merchantId: order.merchantId,
    orderId: order.id,
    conversationId: order.conversationId,
    event: AUDIT.MONNIFY_INVOICE_CREATED,
    actor: "SYSTEM",
    metadata: { invoiceReference, attempt, mode: created.mode },
  });

  return {
    payment,
    checkoutUrl: created.checkoutUrl,
    virtualAccount: created.virtualAccount as Record<string, unknown> | null,
  };
}

/**
 * The Kora reference that pays this order's own merchant. Blocks checkout when
 * their account isn't approved: money must never quietly go elsewhere.
 */
async function readyKoraSplitRef(merchantId: string): Promise<string> {
  const profile = await prisma.merchantPaymentProfile.findFirst({
    where: { merchantId, active: true, koraStatus: "READY", koraSplitRef: { not: null } },
    orderBy: { createdAt: "desc" },
    select: { koraSplitRef: true },
  });
  if (!profile?.koraSplitRef) {
    throw new CheckoutBlockedError(
      "This shop can't take payments yet because its payout account is still being set up. Your order is saved, and you haven't been charged."
    );
  }
  return profile.koraSplitRef;
}

async function upsertPaymentRow(
  orderId: string,
  data: {
    provider: "MONNIFY" | "KORA" | "DEMO";
    state: PaymentState;
    invoiceReference: string;
    attempt: number;
    expectedAmountKobo: number;
    transactionReference?: string | null;
    checkoutUrl?: string | null;
    virtualAccount?: Prisma.InputJsonValue;
    sanitizedResponse?: Prisma.InputJsonValue;
    subAccountCodeSnapshot?: string | null;
    splitPercentageSnapshot?: number | null;
    routedToPlatform?: boolean;
    platformFeeKobo?: number;
    koraSplitRef?: string | null;
  }
): Promise<Payment> {
  const existing = await prisma.payment.findUnique({ where: { orderId } });
  if (existing) {
    if (existing.state === "PAID") throw new Error("payment already PAID");
    return prisma.payment.update({
      where: { orderId },
      data: {
        provider: data.provider,
        state: data.state,
        invoiceReference: data.invoiceReference,
        attempt: data.attempt,
        expectedAmountKobo: data.expectedAmountKobo,
        transactionReference: data.transactionReference ?? null,
        paymentReference: null,
        checkoutUrl: data.checkoutUrl ?? null,
        virtualAccount: data.virtualAccount,
        sanitizedResponse: data.sanitizedResponse,
        subAccountCodeSnapshot: data.subAccountCodeSnapshot ?? null,
        splitPercentageSnapshot: data.splitPercentageSnapshot ?? null,
        routedToPlatform: data.routedToPlatform ?? false,
        platformFeeKobo: data.platformFeeKobo ?? 0,
        koraSplitRef: data.koraSplitRef ?? null,
        verifiedAt: null,
        paidAmountKobo: 0,
        method: null,
      },
    });
  }
  return prisma.payment.create({
    data: {
      orderId,
      provider: data.provider,
      state: data.state,
      invoiceReference: data.invoiceReference,
      attempt: data.attempt,
      expectedAmountKobo: data.expectedAmountKobo,
      transactionReference: data.transactionReference ?? null,
      checkoutUrl: data.checkoutUrl ?? null,
      virtualAccount: data.virtualAccount,
      sanitizedResponse: data.sanitizedResponse,
      subAccountCodeSnapshot: data.subAccountCodeSnapshot ?? null,
      splitPercentageSnapshot: data.splitPercentageSnapshot ?? null,
      routedToPlatform: data.routedToPlatform ?? false,
      platformFeeKobo: data.platformFeeKobo ?? 0,
      koraSplitRef: data.koraSplitRef ?? null,
    },
  });
}

// --- Verified-transaction application -------------------------------------------

export interface ApplyResult {
  paymentState: PaymentState;
  transitionedToPaid: boolean;
  receiptToken: string | null;
  orderId: string;
  merchantId: string;
}

function mapProviderStatus(
  verified: VerifiedTransaction,
  expectedKobo: number
): { state: PaymentState; paidKobo: number } {
  const paidKobo = verified.amountPaidNaira
    ? nairaAmountToKobo(verified.amountPaidNaira)
    : 0;
  const status = verified.paymentStatus.toUpperCase();

  if (status === "PAID" || status === "OVERPAID" || status === "PARTIALLY_PAID") {
    if (paidKobo > expectedKobo) return { state: "OVERPAID", paidKobo };
    if (paidKobo < expectedKobo) return { state: "PARTIALLY_PAID", paidKobo };
    return { state: "PAID", paidKobo };
  }
  if (status === "PENDING") return { state: "PENDING", paidKobo };
  if (status === "EXPIRED") return { state: "EXPIRED", paidKobo };
  if (status === "REVERSED") return { state: "REVERSED", paidKobo };
  if (status === "FAILED" || status === "CANCELLED") {
    return { state: "FAILED", paidKobo };
  }
  return { state: "PENDING", paidKobo };
}

/**
 * Applies a server-verified provider transaction to a payment + order in one
 * database transaction. Idempotent: re-applying the same verified state is a
 * no-op and never duplicates receipts.
 */
export async function applyVerifiedTransaction(
  paymentId: string,
  verified: VerifiedTransaction
): Promise<ApplyResult> {
  if (verified.currencyCode && verified.currencyCode !== "NGN") {
    throw new Error(`unexpected currency: ${verified.currencyCode}`);
  }

  const result = await prisma.$transaction(
    async (tx) => {
    const payment = await tx.payment.findUniqueOrThrow({
      where: { id: paymentId },
      include: { order: true },
    });
    const wasPaid = payment.state === "PAID";
    const { state, paidKobo } = mapProviderStatus(
      verified,
      payment.expectedAmountKobo
    );

    // A PAID payment is final — never downgraded by late/duplicate events.
    const nextState = wasPaid ? "PAID" : state;

    await tx.payment.update({
      where: { id: payment.id },
      data: {
        state: nextState,
        paidAmountKobo: Math.max(paidKobo, wasPaid ? payment.paidAmountKobo : 0),
        method: verified.paymentMethod ?? payment.method,
        transactionReference:
          payment.transactionReference ?? verified.transactionReference,
        paymentReference: payment.paymentReference ?? verified.paymentReference,
        sanitizedResponse: verified.sanitizedResponse as Prisma.InputJsonValue,
        verifiedAt: new Date(),
      },
    });

    const transitionedToPaid = !wasPaid && nextState === "PAID";
    let receiptToken: string | null = null;

    if (transitionedToPaid) {
      await tx.order.update({
        where: { id: payment.orderId },
        data: {
          state: "PAID",
          paidAt: new Date(),
          // Fulfilment begins the moment payment is verified. The customer's
          // payment-confirmation message doubles as the "order received" notice.
          fulfilmentStatus: "RECEIVED",
        },
      });
      await tx.fulfilmentEvent.create({
        data: {
          orderId: payment.orderId,
          status: "RECEIVED",
          actorType: "SYSTEM",
          notified: true,
        },
      });
      const { receipt } = await issueReceipt(payment.orderId, tx);
      receiptToken = receipt.token;

      // Payment verification and settlement are separate facts: verified
      // money creates a PENDING settlement; only a settlement event or
      // reconciliation may mark it SETTLED.
      // A Kora split goes to the account chosen at checkout, which the merchant
      // may have replaced since.
      const settlementProfile = await tx.merchantPaymentProfile.findFirst({
        where: {
          merchantId: payment.order.merchantId,
          ...(payment.koraSplitRef
            ? { koraSplitRef: payment.koraSplitRef }
            : { active: true }),
        },
        orderBy: { createdAt: "desc" },
      });
      const grossKobo = paidKobo || payment.expectedAmountKobo;
      await tx.settlement.upsert({
        where: { paymentId: payment.id },
        update: {},
        create: {
          paymentId: payment.id,
          merchantId: payment.order.merchantId,
          grossAmountKobo: grossKobo,
          feeKobo: payment.platformFeeKobo,
          // Before Kora's payout fee, which it doesn't report to us.
          netAmountKobo: grossKobo - payment.platformFeeKobo,
          state: "PENDING",
          // Kora without a split: money lands in the Confirmly balance and
          // reaches the merchant through a wallet withdrawal (payout).
          destinationMasked:
            payment.provider === "KORA" && !payment.koraSplitRef
              ? "Confirmly wallet (paid out on withdrawal)"
              : payment.routedToPlatform
                ? "platform account"
                : (settlementProfile?.accountNumberMasked ?? null),
        },
      });
      await recordAudit({
        tx,
        merchantId: payment.order.merchantId,
        orderId: payment.orderId,
        conversationId: payment.order.conversationId,
        event: "Settlement pending",
        actor: "SYSTEM",
      });
      await recordAudit({
        tx,
        merchantId: payment.order.merchantId,
        orderId: payment.orderId,
        conversationId: payment.order.conversationId,
        event: AUDIT.TRANSACTION_VERIFIED,
        actor: "PROVIDER",
        metadata: {
          paymentStatus: verified.paymentStatus,
          method: verified.paymentMethod,
        },
      });
      await recordAudit({
        tx,
        merchantId: payment.order.merchantId,
        orderId: payment.orderId,
        conversationId: payment.order.conversationId,
        event: AUDIT.ORDER_PAID,
        actor: "SYSTEM",
      });
      await recordAudit({
        tx,
        merchantId: payment.order.merchantId,
        orderId: payment.orderId,
        conversationId: payment.order.conversationId,
        event: AUDIT.RECEIPT_GENERATED,
        actor: "SYSTEM",
      });
      await tx.conversation.updateMany({
        where: { id: payment.order.conversationId ?? "" },
        data: { state: "PAID" },
      });
    } else if (
      !wasPaid &&
      (nextState === "PARTIALLY_PAID" || nextState === "OVERPAID")
    ) {
      // Preserve the discrepancy for merchant review — never auto-fulfil.
      await tx.order.update({
        where: { id: payment.orderId },
        data: { state: "NEEDS_ATTENTION" },
      });
      await recordAudit({
        tx,
        merchantId: payment.order.merchantId,
        orderId: payment.orderId,
        conversationId: payment.order.conversationId,
        event: AUDIT.PAYMENT_EXCEPTION,
        actor: "PROVIDER",
        metadata: { state: nextState },
      });
    } else if (!wasPaid && nextState !== payment.state) {
      await recordAudit({
        tx,
        merchantId: payment.order.merchantId,
        orderId: payment.orderId,
        conversationId: payment.order.conversationId,
        event: AUDIT.TRANSACTION_VERIFIED,
        actor: "PROVIDER",
        metadata: { paymentStatus: verified.paymentStatus, state: nextState },
      });
    }

    return {
      paymentState: nextState,
      transitionedToPaid,
      receiptToken,
      orderId: payment.orderId,
      merchantId: payment.order.merchantId,
    };
    },
    // Generous limits: the transaction spans several audit writes and must
    // survive high-latency links to the database.
    { timeout: 25_000, maxWait: 10_000 }
  );

  // Credit the business wallet once, after the payment is durably PAID.
  // Idempotent (unique type+paymentId); no-op when Kora already pays the
  // merchant directly.
  if (result.transitionedToPaid) {
    const { creditPaymentToLedger } = await import("@/lib/business/service");
    await creditPaymentToLedger(paymentId).catch((err) => {
      // The scheduled reconciliation tries again.
      logger.error("wallet credit failed", {
        paymentId,
        reason: err instanceof Error ? err.message : "unknown",
      });
    });
    // Book the GIGL courier when the customer chose it at checkout.
    const { maybeAutoBookShipment } = await import("@/lib/gigl/service");
    await maybeAutoBookShipment(result.orderId).catch(() => {});
  }
  return result;
}

// --- Verification entry points --------------------------------------------------

/** Verifies one payment with the provider that created it and applies the result. */
export async function verifyAndApplyPayment(
  paymentId: string
): Promise<ApplyResult> {
  const payment = await prisma.payment.findUniqueOrThrow({
    where: { id: paymentId },
  });
  if (payment.provider === "DEMO") {
    throw new Error("demo payments cannot be verified with a provider");
  }
  const verified = await verifyWithGateway(payment);
  return applyVerifiedTransaction(payment.id, verified);
}

/** Sends the WhatsApp receipt once per PAID order. */
export async function sendPaidNotification(result: ApplyResult) {
  if (!result.orderId) return;
  const order = await prisma.order.findUnique({
    where: { id: result.orderId },
    include: { customer: true, receipt: true },
  });
  if (!order) return;
  if (order.receipt?.status === "SENT") return;
  if (!result.transitionedToPaid && order.state !== "PAID" && order.state !== "COMPLETED") return;
  let token = result.receiptToken || order.receipt?.token;
  if (!token) {
    const { issueReceipt } = await import("@/lib/receipts");
    const { receipt } = await issueReceipt(order.id);
    token = receipt.token;
  }
  if (!token) return;
  const { sendReceiptViaWhatsApp } = await import("@/lib/whatsapp/sendReceipt");
  try {
    const delivery = await sendReceiptViaWhatsApp({ orderId: result.orderId });
    if (delivery.success) {
      await recordAudit({
        merchantId: result.merchantId,
        orderId: result.orderId,
        conversationId: order.conversationId,
        event: AUDIT.WHATSAPP_CONFIRMATION_SENT,
        actor: "SYSTEM",
      });
    } else {
      // Fallback to text message if WhatsApp image delivery had an issue
      const { buildReceiptText } = await import("@/lib/orders/summary");
      const { sendToCustomer } = await import("@/lib/orders/outbound");
      await sendToCustomer({
        merchantId: result.merchantId,
        customer: order.customer,
        conversationId: order.conversationId,
        kind: "text",
        text: buildReceiptText(receiptUrl(token), order.reference),
      });
      await recordAudit({
        merchantId: result.merchantId,
        orderId: result.orderId,
        conversationId: order.conversationId,
        event: AUDIT.WHATSAPP_CONFIRMATION_SENT,
        actor: "SYSTEM",
      });
    }
  } catch (err) {
    logger.error("failed to send WhatsApp receipt", {
      orderId: result.orderId,
      reason: err instanceof Error ? err.message : "unknown",
    });
  }
}

// --- Reconciliation --------------------------------------------------------------

/**
 * Safety net for missed webhooks: re-verifies stale PENDING/CREATED payments
 * directly with their provider (Monnify or Kora).
 */
export async function reconcilePendingPayments(olderThanMinutes = 5): Promise<{
  checked: number;
  transitioned: number;
}> {
  const cutoff = new Date(Date.now() - olderThanMinutes * 60_000);
  const stale = await prisma.payment.findMany({
    where: {
      provider: { in: ["MONNIFY", "KORA"] },
      state: { in: ["CREATED", "PENDING"] },
      updatedAt: { lt: cutoff },
    },
    take: 25,
    orderBy: { updatedAt: "asc" },
  });

  let transitioned = 0;
  for (const payment of stale) {
    try {
      const result = await verifyAndApplyPayment(payment.id);
      if (result.transitionedToPaid) {
        transitioned++;
        await sendPaidNotification(result);
      }
    } catch (err) {
      logger.warn("reconciliation check failed", {
        paymentId: payment.id,
        reason: err instanceof Error ? err.message : "unknown",
      });
    }
  }
  return { checked: stale.length, transitioned };
}
