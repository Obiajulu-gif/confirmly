import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { formatNaira } from "@/lib/money";
import { Badge, Card, EmptyState, orderDisplayState, StatCard, stateLabel, stateTone } from "@/components/ui";
import {
  getConsolidatedMetrics,
  getBranchComparison,
} from "@/lib/business/service";
import { getDashboardScope, scopedBranchIds } from "@/lib/business/scope";

export const dynamic = "force-dynamic";
export const metadata = { title: "Overview" };

export default async function OverviewPage() {
  const scope = await getDashboardScope();
  if (!scope) redirect("/onboarding");

  const branchIds = scopedBranchIds(scope);
  const [metrics, comparison, recent, noLocation] = await Promise.all([
    getConsolidatedMetrics(branchIds),
    scope.role === "MERCHANT" && !scope.activeBranchId
      ? getBranchComparison(branchIds)
      : Promise.resolve([]),
    prisma.order.findMany({
      where: { merchantId: { in: branchIds } },
      orderBy: { createdAt: "desc" },
      take: 6,
      include: {
        customer: { select: { name: true, phoneNumber: true } },
        payment: { select: { state: true } },
      },
    }),
    prisma.merchant.findFirst({
      where: { id: scope.activeBranchId ?? branchIds[0], storeLatitude: null },
      select: { id: true },
    }),
  ]);

  const branchName = scope.activeBranchId
    ? (scope.branches.find((b) => b.id === scope.activeBranchId)?.name ?? "Branch")
    : null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-ink-900">Home</h1>
        {branchName && scope.branches.length > 1 ? (
          <p className="mt-1 text-sm text-ink-500">{branchName}</p>
        ) : null}
      </div>

      {noLocation && branchIds.length ? (
        <p className="text-sm text-ink-700">
          Add your store location so customers can see delivery fees.{" "}
          <Link href="/dashboard/delivery" className="font-semibold text-brand-700 hover:underline">
            Add location
          </Link>
        </p>
      ) : null}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard
          label="Sales"
          value={formatNaira(metrics.verifiedRevenueKobo)}
          sub={`${metrics.paidOrders} paid of ${metrics.totalOrders} orders`}
        />
        <StatCard
          label="Unpaid orders"
          value={metrics.pendingOrders.toLocaleString()}
          sub={`${metrics.cancelledOrders} cancelled`}
        />
        <StatCard
          label="Open chats"
          value={metrics.openChats.toLocaleString()}
          sub={`${metrics.chatsNeedingAttention} need attention`}
        />
        <StatCard
          label="Low stock"
          value={(metrics.lowStock + metrics.outOfStock).toLocaleString()}
          sub={`${metrics.outOfStock} out of stock`}
        />
      </div>

      {comparison.length > 1 ? (
        <Card title="Branches">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-sm">
              <thead>
                <tr className="border-b border-ink-900/10 text-sm text-ink-500">
                  <th className="py-2 pr-4 font-semibold">Branch</th>
                  <th className="py-2 pr-4 font-semibold">Status</th>
                  <th className="py-2 pr-4 font-semibold">Paid orders</th>
                  <th className="py-2 font-semibold">Sales</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-900/5">
                {comparison.map((b) => (
                  <tr key={b.id} className="hover:bg-brand-50/40">
                    <td className="py-3 pr-4 font-medium text-ink-900">
                      <Link href={`/dashboard/branches/${b.id}`} className="hover:underline">
                        {b.name}
                      </Link>
                    </td>
                    <td className="py-3 pr-4">
                      <Badge tone={b.status === "ACTIVE" ? "success" : "neutral"}>
                        {stateLabel(b.status)}
                      </Badge>
                    </td>
                    <td className="py-3 pr-4 tabular-nums">{b.paidOrders}</td>
                    <td className="py-3 font-medium tabular-nums">
                      {formatNaira(b.verifiedRevenueKobo)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : null}

      <Card
        title="Latest orders"
        action={
          <Link href="/dashboard/orders" className="text-sm font-medium text-brand-700 hover:underline">
            See all
          </Link>
        }
      >
        {recent.length === 0 ? (
          <EmptyState title="No orders yet" hint="Share your store link to get your first order." />
        ) : (
          <ul className="divide-y divide-ink-900/5 text-sm">
            {recent.map((order) => {
              const state = orderDisplayState(order.state, order.payment?.state);
              return (
                <li key={order.id}>
                  <Link
                    href={`/dashboard/orders/${order.id}`}
                    className="flex items-center justify-between gap-3 py-3 hover:bg-brand-50/40"
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-ink-900">
                        {order.customer.name ?? order.customer.phoneNumber}
                      </span>
                      <span className="block text-xs text-ink-500">
                        {order.createdAt.toLocaleString("en-NG", {
                          dateStyle: "medium",
                          timeStyle: "short",
                          timeZone: "Africa/Lagos",
                        })}
                      </span>
                    </span>
                    <span className="flex shrink-0 items-center gap-3">
                      <span className="font-medium tabular-nums">{formatNaira(order.totalKobo)}</span>
                      <Badge tone={stateTone(state)}>{stateLabel(state)}</Badge>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}
