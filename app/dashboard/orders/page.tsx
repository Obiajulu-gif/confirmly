import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { formatNaira } from "@/lib/money";
import { Badge, Card, EmptyState, orderDisplayState, stateLabel, stateTone } from "@/components/ui";
import { getDashboardScope, scopedBranchIds } from "@/lib/business/scope";
import type { OrderState, Prisma } from "@prisma/client";

export const dynamic = "force-dynamic";
export const metadata = { title: "Orders" };

function shipmentTone(status: string) {
  if (status === "DELIVERED") return "success" as const;
  if (status === "CANCELLED" || status === "FAILED") return "danger" as const;
  return "info" as const;
}

const FILTERS: Array<{ value: string; label: string }> = [
  { value: "", label: "All" },
  { value: "PAYMENT_PENDING", label: "Waiting for payment" },
  { value: "PAID", label: "Paid" },
  { value: "NEEDS_ATTENTION", label: "Needs attention" },
  { value: "FULFILLING", label: "Preparing" },
  { value: "COMPLETED", label: "Completed" },
  { value: "CANCELLED", label: "Cancelled" },
];

export default async function OrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; state?: string }>;
}) {
  const scope = await getDashboardScope();
  if (!scope) redirect("/dashboard");
  const { q, state } = await searchParams;
  const branchIds = scopedBranchIds(scope);
  const showBranch = branchIds.length > 1;

  const where: Prisma.OrderWhereInput = { merchantId: { in: branchIds } };
  if (state && FILTERS.some((f) => f.value === state)) {
    where.state = state as OrderState;
  }
  if (q) {
    where.OR = [
      { reference: { contains: q, mode: "insensitive" } },
      { customer: { name: { contains: q, mode: "insensitive" } } },
      { customer: { phoneNumber: { contains: q } } },
      { items: { some: { productNameSnapshot: { contains: q, mode: "insensitive" } } } },
    ];
  }

  const orders = await prisma.order.findMany({
    where,
    include: {
      customer: true,
      items: true,
      payment: true,
      merchant: { select: { name: true } },
      shipment: { select: { status: true, waybill: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 100,
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold tracking-tight text-ink-900">Orders</h1>
        <a
          href="/api/business/reports/export"
          title="All orders. Customer numbers are partly hidden."
          className="rounded-lg border border-ink-900/10 px-3 py-2 text-sm font-semibold text-ink-700 hover:bg-ink-900/5"
        >
          Download
        </a>
      </div>

      <Card>
        <form method="GET" className="flex flex-col gap-3 sm:flex-row">
          <input
            type="search"
            name="q"
            defaultValue={q ?? ""}
            placeholder="Search orders"
            aria-label="Search orders"
            className="flex-1 rounded-lg border border-ink-900/10 bg-surface px-3 py-2 text-sm"
          />
          <select
            name="state"
            defaultValue={state ?? ""}
            aria-label="Filter by state"
            className="rounded-lg border border-ink-900/10 bg-surface px-3 py-2 text-sm"
          >
            {FILTERS.map((f) => (
              <option key={f.value} value={f.value}>
                {f.label}
              </option>
            ))}
          </select>
          <button
            type="submit"
            className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
          >
            Filter
          </button>
        </form>

        {orders.length === 0 ? (
          <div className="mt-6">
            <EmptyState
              title={q || state ? "No orders match" : "No orders yet"}
              hint="Orders from WhatsApp appear here."
            />
          </div>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-ink-900/10 text-sm text-ink-500">
                  <th className="py-2 pr-4 font-semibold">Order</th>
                  {showBranch ? (
                    <th className="hidden py-2 pr-4 font-semibold sm:table-cell">Branch</th>
                  ) : null}
                  <th className="hidden py-2 pr-4 font-semibold sm:table-cell">Customer</th>
                  <th className="hidden py-2 pr-4 font-semibold sm:table-cell">Items</th>
                  <th className="py-2 pr-4 font-semibold">Amount</th>
                  <th className="hidden py-2 pr-4 font-semibold sm:table-cell">Date</th>
                  <th className="py-2 pr-4 font-semibold">Status</th>
                  <th className="hidden py-2 font-semibold sm:table-cell">Courier</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-900/5">
                {orders.map((order) => (
                  <tr key={order.id} className="hover:bg-brand-50/40">
                    <td className="py-3 pr-4">
                      <Link
                        href={`/dashboard/orders/${order.id}`}
                        className="font-mono font-semibold text-brand-700 hover:underline"
                      >
                        {order.reference}
                      </Link>
                      <span className="mt-0.5 block text-xs text-ink-500 sm:hidden">
                        {order.customer.name ?? order.customer.phoneNumber}
                      </span>
                    </td>
                    {showBranch ? (
                      <td className="hidden py-3 pr-4 text-ink-600 sm:table-cell">{order.merchant.name}</td>
                    ) : null}
                    <td className="hidden py-3 pr-4 text-ink-700 sm:table-cell">
                      {order.customer.name ?? order.customer.phoneNumber}
                    </td>
                    <td className="hidden py-3 pr-4 text-ink-700 sm:table-cell">
                      {order.items
                        .map((i) => `${i.quantity}× ${i.productNameSnapshot}`)
                        .join(", ")}
                    </td>
                    <td className="py-3 pr-4 font-medium tabular-nums">
                      {formatNaira(order.totalKobo)}
                    </td>
                    <td className="hidden py-3 pr-4 text-xs tabular-nums text-ink-500 sm:table-cell">
                      {order.createdAt.toLocaleString("en-NG", {
                        dateStyle: "short",
                        timeStyle: "short",
                      })}
                    </td>
                    <td className="py-3 pr-4">
                      <Badge tone={stateTone(orderDisplayState(order.state, order.payment?.state))}>
                        {stateLabel(orderDisplayState(order.state, order.payment?.state))}
                      </Badge>
                    </td>
                    <td className="hidden py-3 sm:table-cell">
                      {order.shipment ? (
                        <Badge tone={shipmentTone(order.shipment.status)}>
                          {stateLabel(order.shipment.status)}
                        </Badge>
                      ) : (
                        <span className="text-ink-400">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
