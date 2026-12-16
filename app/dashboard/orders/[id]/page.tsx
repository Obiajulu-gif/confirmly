import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { canAccessBranch, getBusinessSession } from "@/lib/authz/business-access";
import { formatNaira } from "@/lib/money";
import { maskReference } from "@/lib/receipts";
import {
  fulfilmentActionLabel,
  fulfilmentStatusLabel,
  nextFulfilmentOptions,
} from "@/lib/orders/fulfilment";
import { giglConfigured } from "@/lib/gigl/client";
import { Badge, Card, stateTone } from "@/components/ui";
import { OrderActions } from "./order-actions";
import { GiglShipment } from "./gigl-shipment";

export const dynamic = "force-dynamic";
export const metadata = { title: "Order details" };

export default async function OrderDetailsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await getBusinessSession();
  if (!session) redirect("/dashboard");
  const { id } = await params;

  const order = await prisma.order.findUnique({
    where: { id },
    include: {
      customer: true,
      items: true,
      payment: true,
      receipt: true,
      conversation: true,
      merchant: {
        select: {
          storeLatitude: true,
          storeLongitude: true,
          phoneNumber: true,
        },
      },
      shipment: { include: { trackings: { orderBy: { occurredAt: "asc" } } } },
      auditEvents: { orderBy: { createdAt: "asc" } },
      issues: { orderBy: { createdAt: "desc" } },
      review: true,
    },
  });
  if (!order) notFound();
  if (!(await canAccessBranch(session, order.merchantId))) notFound();

  const fulfilmentOptions = nextFulfilmentOptions(
    order.fulfilmentStatus,
    order.deliveryMethod
  ).map((to) => ({ to, label: fulfilmentActionLabel(to, order.deliveryMethod) }));

  // GIGL courier: show the card for delivery orders when GIGL is configured or
  // a shipment already exists. Booking needs payment, a store origin and a pin.
  const isDelivery = order.deliveryMethod !== "PICKUP";
  const showCourier =
    isDelivery && (giglConfigured() || order.shipment != null);
  const paid =
    order.fulfilmentStatus !== "AWAITING_PAYMENT" && order.paidAt != null;
  const hasStore =
    order.merchant.storeLatitude != null &&
    order.merchant.storeLongitude != null &&
    Boolean(order.merchant.phoneNumber);
  const hasPin =
    order.deliveryLatitude != null && order.deliveryLongitude != null;
  const canBook =
    giglConfigured() && paid && hasStore && hasPin && order.shipment == null;
  const blockedReason = !paid
    ? "Booking unlocks once payment is verified."
    : !hasStore
      ? "Set your store location and phone number in Settings before booking a courier."
      : !hasPin
        ? "This order has no delivery location pin to book against."
        : !giglConfigured()
          ? "Courier booking is not configured."
          : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <Link
            href="/dashboard/orders"
            className="text-sm font-medium text-ink-500 hover:text-brand-700"
          >
            ← Orders
          </Link>
          <h1 className="break-all font-mono text-xl font-bold tracking-tight text-ink-900 sm:text-2xl">
            {order.reference}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={stateTone(order.payment?.state ?? "CREATED")}>
            Payment: {order.payment?.state ?? "none"}
          </Badge>
          <Badge tone={stateTone(order.state)}>{order.state}</Badge>
          {order.fulfilmentStatus !== "AWAITING_PAYMENT" ? (
            <Badge tone={order.fulfilmentStatus === "DELIVERED" ? "success" : "info"}>
              {fulfilmentStatusLabel(order.fulfilmentStatus)}
            </Badge>
          ) : null}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card title="Items">
            <ul className="divide-y divide-ink-900/5">
              {order.items.map((item) => (
                <li key={item.id} className="flex justify-between gap-3 py-3 text-sm">
                  <span className="min-w-0 break-words text-ink-700">
                    {item.quantity} × {item.productNameSnapshot}
                    {item.variantSnapshot ? (
                      <span className="text-ink-500"> ({item.variantSnapshot})</span>
                    ) : null}
                    <span className="block text-xs text-ink-500">
                      @ {formatNaira(item.unitPriceKoboSnapshot)} (locked at
                      confirmation)
                    </span>
                  </span>
                  <span className="shrink-0 font-medium tabular-nums">
                    {formatNaira(item.lineTotalKobo)}
                  </span>
                </li>
              ))}
            </ul>
            <dl className="mt-3 space-y-1 border-t border-ink-900/10 pt-3 text-sm">
              <div className="flex justify-between">
                <dt className="text-ink-500">Subtotal</dt>
                <dd className="tabular-nums">{formatNaira(order.subtotalKobo)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-ink-500">
                  {order.deliveryMethod === "PICKUP"
                    ? "Pickup"
                    : `Delivery${order.deliveryZone ? ` — ${order.deliveryZone}` : ""}`}
                </dt>
                <dd className="tabular-nums">{formatNaira(order.deliveryFeeKobo)}</dd>
              </div>
              <div className="flex justify-between text-base font-bold text-ink-900">
                <dt>Total</dt>
                <dd className="tabular-nums">{formatNaira(order.totalKobo)}</dd>
              </div>
            </dl>
          </Card>

          <Card title="Timeline">
            {order.auditEvents.length === 0 ? (
              <p className="text-sm text-ink-500">No events recorded.</p>
            ) : (
              <ol className="relative space-y-4 border-l border-ink-900/10 pl-5">
                {order.auditEvents.map((event) => (
                  <li key={event.id} className="relative">
                    <span className="absolute -left-[26px] top-1 h-3 w-3 rounded-full border-2 border-surface-raised bg-brand-500" />
                    <p className="text-sm font-medium text-ink-900">
                      {event.event}
                    </p>
                    <p className="text-xs text-ink-500">
                      {event.actor} ·{" "}
                      {event.createdAt.toLocaleString("en-NG", {
                        dateStyle: "medium",
                        timeStyle: "medium",
                      })}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </Card>
        </div>

        <div className="space-y-6">
          <Card title="Actions">
            <OrderActions
              orderId={order.id}
              paymentId={order.payment?.id ?? null}
              orderState={order.state}
              paymentState={order.payment?.state ?? null}
              provider={order.payment?.provider ?? null}
              fulfilmentStatus={order.fulfilmentStatus}
              fulfilmentOptions={fulfilmentOptions}
            />
          </Card>

          {showCourier ? (
            <Card title="Delivery (GIG Logistics)">
              <GiglShipment
                orderId={order.id}
                canBook={canBook}
                blockedReason={blockedReason}
                shipment={
                  order.shipment
                    ? {
                        id: order.shipment.id,
                        status: order.shipment.status,
                        waybill: order.shipment.waybill,
                        priceKobo: order.shipment.priceKobo,
                        bookedAt:
                          order.shipment.bookedAt?.toISOString() ?? null,
                        trackings: order.shipment.trackings.map((t) => ({
                          statusCode: t.statusCode,
                          reason: t.reason,
                          occurredAt: t.occurredAt?.toISOString() ?? null,
                        })),
                      }
                    : null
                }
              />
            </Card>
          ) : null}

          <Card title="Customer">
            <dl className="space-y-2 text-sm">
              <div>
                <dt className="text-xs uppercase tracking-wide text-ink-500">Name</dt>
                <dd className="font-medium text-ink-900">
                  {order.customer.name ?? "—"}
                </dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-wide text-ink-500">Phone</dt>
                <dd className="font-medium text-ink-900">
                  {order.customer.phoneNumber}
                </dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-wide text-ink-500">
                  Delivery address
                </dt>
                <dd className="break-words font-medium text-ink-900">
                  {order.deliveryAddress ?? "—"}
                </dd>
                {order.deliveryLatitude != null && order.deliveryLongitude != null ? (
                  <dd className="mt-1">
                    <a
                      href={`https://www.google.com/maps?q=${order.deliveryLatitude},${order.deliveryLongitude}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-sm font-medium text-brand-700 hover:underline"
                    >
                      Open customer&apos;s pin in Google Maps
                      {order.deliveryDistanceKm != null
                        ? ` (${order.deliveryDistanceKm.toFixed(1)} km)`
                        : ""}
                    </a>
                  </dd>
                ) : null}
              </div>
            </dl>
            {order.conversation ? (
              <Link
                href={`/dashboard/conversations/${order.conversation.id}`}
                className="mt-3 inline-block text-sm font-semibold text-brand-700 hover:underline"
              >
                Open conversation →
              </Link>
            ) : null}
          </Card>

          <Card title="Payment">
            {order.payment ? (
              <dl className="space-y-2 text-sm">
                <div className="flex justify-between">
                  <dt className="text-ink-500">Provider</dt>
                  <dd className="font-medium">{order.payment.provider}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-ink-500">Invoice ref</dt>
                  <dd className="font-mono text-xs">{order.payment.invoiceReference}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-ink-500">Provider ref</dt>
                  <dd className="font-mono text-xs">
                    {maskReference(order.payment.transactionReference)}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-ink-500">Expected</dt>
                  <dd className="tabular-nums">
                    {formatNaira(order.payment.expectedAmountKobo)}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-ink-500">Paid</dt>
                  <dd className="tabular-nums">
                    {formatNaira(order.payment.paidAmountKobo)}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-ink-500">Attempt</dt>
                  <dd>{order.payment.attempt}</dd>
                </div>
                {order.payment.verifiedAt ? (
                  <div className="flex justify-between">
                    <dt className="text-ink-500">Last verified</dt>
                    <dd className="text-xs tabular-nums">
                      {order.payment.verifiedAt.toLocaleString("en-NG")}
                    </dd>
                  </div>
                ) : null}
              </dl>
            ) : (
              <p className="text-sm text-ink-500">No payment created yet.</p>
            )}
            {order.receipt ? (
              <Link
                href={`/receipt/${order.receipt.token}`}
                className="mt-3 inline-block text-sm font-semibold text-brand-700 hover:underline"
              >
                View public receipt →
              </Link>
            ) : null}
          </Card>

          {order.issues.length > 0 ? (
            <Card title="Customer reports">
              <ul className="space-y-3">
                {order.issues.map((issue) => (
                  <li key={issue.id} className="text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-semibold text-ink-700">
                        {issue.reference}
                      </span>
                      <Badge tone={issue.status === "RESOLVED" ? "success" : "danger"}>
                        {issue.status}
                      </Badge>
                    </div>
                    <p className="mt-0.5 font-medium text-ink-900">
                      {issue.category.replace(/_/g, " ").toLowerCase()}
                    </p>
                    {issue.description ? (
                      <p className="text-ink-600">{issue.description}</p>
                    ) : null}
                    <p className="mt-0.5 text-xs text-ink-500">
                      {issue.createdAt.toLocaleString("en-NG", {
                        dateStyle: "medium",
                        timeStyle: "short",
                      })}
                    </p>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}

          {order.review ? (
            <Card title="Customer review">
              <p className="text-lg">{"⭐".repeat(order.review.rating)}</p>
              {order.review.comment ? (
                <p className="mt-1 text-sm text-ink-700">
                  “{order.review.comment}”
                </p>
              ) : null}
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}
