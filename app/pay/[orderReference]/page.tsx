import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowLeft,
  BadgeCheck,
  Clock3,
  CreditCard,
  Landmark,
  Lock,
  RefreshCw,
} from "lucide-react";
import { prisma } from "@/lib/db";
import { env, isDemoMode } from "@/lib/env";
import { formatNaira } from "@/lib/money";
import {
  CheckoutBlockedError,
  createPaymentForOrder,
  verifyAndApplyPayment,
  sendPaidNotification,
} from "@/lib/payments/service";
import { activeGateway } from "@/lib/payments/gateway";
import { customerPaysFee, gatewayName, isGateway } from "@/lib/payments/types";
import { logger } from "@/lib/logger";
import { ConfirmlyLogo } from "@/components/logo";
import { Badge, stateLabel } from "@/components/ui";
import { refreshPaymentStatusAction } from "../actions";

const ORDER_INCLUDE = {
  items: true,
  payment: true,
  merchant: true,
  receipt: true,
} as const;

export const dynamic = "force-dynamic";

/**
 * Public checkout page. Display-only: it never changes payment state — the
 * refresh button asks the SERVER to re-verify with the provider. The merchant's
 * settlement bank account is never shown; transfer details are the temporary
 * Monnify account generated for this transaction.
 */
export default async function PayPage({
  params,
}: {
  params: Promise<{ orderReference: string }>;
}) {
  const { orderReference } = await params;
  let order = await prisma.order.findUnique({
    where: { reference: orderReference },
    include: ORDER_INCLUDE,
  });
  if (!order) notFound();

  // Lazily create the Monnify checkout if the order was placed but payment
  // creation didn't complete during the Flow (a transient provider/DB hiccup
  // leaves the order with no payment and only the fallback /pay link). This is
  // the retry the Flow's fallback comment promises. Never for demo or already
  // -paid orders; a CheckoutBlockedError falls through to the notice below.
  // Payment state is still only ever set to PAID by a verified transaction.
  const needsCheckout =
    order.state !== "PAID" &&
    order.state !== "COMPLETED" &&
    !isDemoMode() &&
    (!order.payment ||
      (isGateway(order.payment.provider) &&
        !order.payment.checkoutUrl &&
        order.payment.state !== "PAID"));
  let blockedReason: string | null = null;
  if (needsCheckout) {
    try {
      await createPaymentForOrder(order.id);
      order =
        (await prisma.order.findUnique({
          where: { reference: orderReference },
          include: ORDER_INCLUDE,
        })) ?? order;
    } catch (err) {
      if (err instanceof CheckoutBlockedError) blockedReason = err.message;
      logger.warn("pay page lazy payment creation failed", {
        reference: orderReference,
        reason: err instanceof Error ? err.message : "unknown",
      });
    }
  }

  // When a user returns from Monnify after successful checkout, the browser redirect
  // can land before the asynchronous webhook has delivered. Verify with Monnify immediately
  // so the user sees their payment confirmed and receipt ready without delay.
  if (
    order.state !== "PAID" &&
    order.state !== "COMPLETED" &&
    order.payment &&
    isGateway(order.payment.provider) &&
    order.payment.state !== "PAID"
  ) {
    try {
      const result = await verifyAndApplyPayment(order.payment.id);
      await sendPaidNotification(result);
      if (result.transitionedToPaid) {
        order =
          (await prisma.order.findUnique({
            where: { reference: orderReference },
            include: ORDER_INCLUDE,
          })) ?? order;
      } else if (
        order.payment.provider === "KORA" &&
        result.paymentState === "EXPIRED"
      ) {
        // Kora itself says this checkout expired unpaid, so replacing it can't
        // orphan a payment. Without this the Pay button is a dead link.
        try {
          await createPaymentForOrder(order.id);
        } finally {
          order =
            (await prisma.order.findUnique({
              where: { reference: orderReference },
              include: ORDER_INCLUDE,
            })) ?? order;
        }
      }
    } catch (err) {
      logger.info("pay page early verification check pending", {
        reference: orderReference,
        reason: err instanceof Error ? err.message : "unknown",
      });
    }
  }

  // Ensure WhatsApp receipt is delivered if the order is confirmed paid and not yet sent
  if (
    (order.state === "PAID" || order.state === "COMPLETED") &&
    (!order.receipt || order.receipt.status !== "SENT")
  ) {
    try {
      const { sendReceiptViaWhatsApp } = await import("@/lib/whatsapp/sendReceipt");
      await sendReceiptViaWhatsApp({ orderId: order.id });
      order =
        (await prisma.order.findUnique({
          where: { reference: orderReference },
          include: ORDER_INCLUDE,
        })) ?? order;
    } catch (err) {
      logger.warn("pay page receipt delivery dispatch failed", {
        reference: orderReference,
        error: err instanceof Error ? err.message : "unknown",
      });
    }
  }

  const paid = order.state === "PAID" || order.state === "COMPLETED";
  const linkExpired =
    order.payment?.provider === "KORA" && order.payment.state === "EXPIRED";
  const payment = order.payment;
  const serviceFeeKobo = payment?.platformFeeKobo ?? 0;
  const payableKobo = order.totalKobo + serviceFeeKobo;
  const gateway = gatewayName(payment?.provider ?? activeGateway());
  const va = payment?.virtualAccount as {
    accountNumber?: string;
    accountName?: string;
    bankName?: string;
    expiresOn?: string;
  } | null;
  const expires =
    va?.expiresOn ??
    (payment
      ? new Date(payment.createdAt.getTime() + 24 * 60 * 60 * 1000)
          .toISOString()
          .slice(0, 16)
          .replace("T", " ")
      : null);

  let waLink: string | null = null;
  try {
    const waNumber = env().WHATSAPP_PUBLIC_NUMBER?.replace(/\D/g, "");
    waLink = waNumber ? `https://wa.me/${waNumber}` : null;
  } catch {
    waLink = null;
  }

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-lg flex-col px-4 py-8">
      <div className="mb-8 flex justify-center">
        <ConfirmlyLogo />
      </div>
      <div className="rounded-card border border-ink-900/5 bg-surface-raised p-6 shadow-sm">
        {/* Merchant + order header */}
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-xs uppercase tracking-wide text-ink-500">
              {order.merchant.name}
            </p>
            <p className="font-mono text-lg font-bold text-ink-900">
              {order.reference}
            </p>
          </div>
          <Badge
            tone={paid ? "success" : payment?.state === "FAILED" ? "danger" : "warning"}
          >
            {stateLabel(paid ? "PAID" : (payment?.state ?? order.state))}
          </Badge>
        </div>

        <ul className="mt-6 space-y-3 border-t border-ink-900/5 pt-4">
          {order.items.map((item) => (
            <li key={item.id} className="flex justify-between gap-3 text-sm">
              <span className="text-ink-700">
                {item.quantity} × {item.productNameSnapshot}
                {item.variantSnapshot ? (
                  <span className="text-ink-500"> ({item.variantSnapshot})</span>
                ) : null}
              </span>
              <span className="font-medium tabular-nums">
                {formatNaira(item.lineTotalKobo)}
              </span>
            </li>
          ))}
          <li className="flex justify-between gap-3 text-sm">
            <span className="text-ink-700">
              {order.deliveryMethod === "PICKUP"
                ? "Pickup"
                : `Delivery${order.deliveryZone ? ` to ${order.deliveryZone}` : ""}`}
            </span>
            <span className="font-medium tabular-nums">
              {formatNaira(order.deliveryFeeKobo)}
            </span>
          </li>
          {serviceFeeKobo > 0 ? (
            <li className="flex justify-between gap-3 text-sm">
              <span className="text-ink-700">Service fee</span>
              <span className="font-medium tabular-nums">
                {formatNaira(serviceFeeKobo)}
              </span>
            </li>
          ) : null}
        </ul>

        <div className="mt-4 flex justify-between border-t border-ink-900/5 pt-4">
          <span className="font-semibold text-ink-900">Total</span>
          <span className="text-lg font-bold tabular-nums text-ink-900">
            {formatNaira(payableKobo)}
          </span>
        </div>

        {paid ? (
          <div className="mt-6 rounded-xl bg-brand-50 p-4 text-sm text-brand-800 ring-1 ring-brand-200">
            <p className="flex items-center gap-2 font-semibold">
              <BadgeCheck className="h-4 w-4" aria-hidden />
              Payment confirmed
            </p>
            <p className="mt-1">
              Your payment was confirmed by {gateway}.
            </p>
            {order.receipt ? (
              <div className="mt-3 flex flex-col sm:flex-row gap-2">
                <Link
                  href={`/receipt/${order.receipt.token}`}
                  className="flex-1 rounded-lg bg-brand-600 px-4 py-2 text-center font-semibold text-white hover:bg-brand-700 transition-colors"
                >
                  View receipt
                </Link>
                <Link
                  href={`/receipts/${order.receipt.id}`}
                  className="flex-1 rounded-lg border border-brand-300 bg-white px-4 py-2 text-center font-semibold text-brand-700 hover:bg-brand-50 transition-colors"
                >
                  Receipt picture
                </Link>
              </div>
            ) : null}
          </div>
        ) : payment && isGateway(payment.provider) ? (
          <div className="mt-6 space-y-4">
            {payment.checkoutUrl && !linkExpired ? (
              <a
                href={payment.checkoutUrl}
                className="block rounded-xl bg-brand-600 px-4 py-3 text-center font-semibold text-white hover:bg-brand-700"
              >
                Pay {formatNaira(payableKobo)}{payment.provider === "KORA" ? " with Kora" : ""}
              </a>
            ) : null}
            {linkExpired ? (
              <p className="rounded-xl bg-amber-50 p-4 text-sm text-amber-800 ring-1 ring-amber-200">
                This payment link has expired. Refresh this page to get a new one.
              </p>
            ) : null}
            {payment.checkoutUrl && !linkExpired && customerPaysFee(payment.provider) ? (
              <p className="text-center text-xs text-ink-500">
                A small payment processing fee is added at checkout.
              </p>
            ) : null}

            {va?.accountNumber ? (
              <div className="rounded-xl border border-ink-900/10 bg-surface p-4 text-sm">
                <p className="flex items-center gap-2 font-semibold text-ink-900">
                  <Landmark className="h-4 w-4 text-brand-700" aria-hidden />
                  Or transfer to this temporary account
                </p>
                <dl className="mt-2 space-y-1 text-ink-700">
                  <div className="flex justify-between">
                    <dt>Bank</dt>
                    <dd className="font-medium">{va.bankName}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt>Account number</dt>
                    <dd className="font-mono text-base font-bold text-ink-900">
                      {va.accountNumber}
                    </dd>
                  </div>
                  {va.accountName ? (
                    <div className="flex justify-between">
                      <dt>Account name</dt>
                      <dd className="font-medium">{va.accountName}</dd>
                    </div>
                  ) : null}
                </dl>
                <p className="mt-2 text-xs text-ink-500">
                  For this order only. Don&apos;t save it or use it again.
                </p>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-500">
              <span className="flex items-center gap-1.5">
                <CreditCard className="h-3.5 w-3.5" aria-hidden />
                {payment.provider === "KORA"
                  ? "Card · Bank transfer"
                  : "Card · Bank transfer · USSD"}
              </span>
              {expires && payment.provider === "MONNIFY" ? (
                <span className="flex items-center gap-1.5">
                  <Clock3 className="h-3.5 w-3.5" aria-hidden />
                  Link expires: {expires}
                </span>
              ) : null}
            </div>

            <form action={refreshPaymentStatusAction}>
              <input type="hidden" name="reference" value={order.reference} />
              <button
                type="submit"
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-ink-900/10 px-4 py-2.5 text-sm font-semibold text-ink-700 transition hover:border-brand-400 hover:text-brand-700"
              >
                <RefreshCw className="h-4 w-4" aria-hidden />
                I&apos;ve paid
              </button>
            </form>

            <p className="flex items-start gap-2 text-center text-xs leading-relaxed text-ink-500">
              <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
              We&apos;ll send your receipt on WhatsApp once {gateway} confirms your
              payment.
            </p>
          </div>
        ) : (
          <p className="mt-6 rounded-xl bg-amber-50 p-4 text-sm text-amber-800 ring-1 ring-amber-200">
            {payment?.provider === "DEMO"
              ? "This is a demo order, so there is no real payment."
              : blockedReason
                ? blockedReason
                : "No payment link yet. Ask the store on WhatsApp for a new one."}
          </p>
        )}
      </div>

      <div className="mt-8 flex flex-col items-center gap-2 text-xs text-ink-500">
        <div className="flex items-center justify-center gap-4">
          {waLink ? (
            <a
              href={waLink}
              className="flex items-center gap-1.5 font-semibold text-brand-700 hover:underline"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
              Back to WhatsApp
            </a>
          ) : null}
          <span>Payments verified by {gateway}</span>
        </div>
        <p className="text-[11px] text-ink-400">Powered by Confirmly</p>
      </div>
    </div>
  );
}
