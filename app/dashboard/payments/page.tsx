import Link from "next/link";
import { redirect } from "next/navigation";
import { TriangleAlert } from "lucide-react";
import { prisma } from "@/lib/db";
import { activeGateway } from "@/lib/payments/gateway";
import { env } from "@/lib/env";
import { formatNaira } from "@/lib/money";
import { MONEY_TABS, SectionTabs } from "@/components/section-tabs";
import { Badge, Card, EmptyState, stateLabel, stateTone } from "@/components/ui";
import { getDashboardScope, scopedBranchIds } from "@/lib/business/scope";
import type { PaymentState, Prisma } from "@prisma/client";

export const dynamic = "force-dynamic";
export const metadata = { title: "Payments" };

const FILTERS: Array<{ value: string; label: string }> = [
  { value: "", label: "All" },
  { value: "PAID", label: "Paid" },
  { value: "PENDING", label: "Pending" },
  { value: "FAILED", label: "Failed" },
  { value: "EXPIRED", label: "Expired" },
  { value: "PARTIALLY_PAID", label: "Partially paid" },
  { value: "OVERPAID", label: "Overpaid" },
  { value: "REVERSED", label: "Reversed" },
];

export default async function PaymentsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; state?: string }>;
}) {
  const scope = await getDashboardScope();
  if (!scope) redirect("/dashboard");
  if (scope.role !== "MERCHANT") redirect("/dashboard");
  const { q, state } = await searchParams;

  const where: Prisma.PaymentWhereInput = {
    order: { merchantId: { in: scopedBranchIds(scope) } },
  };
  if (state && FILTERS.some((f) => f.value === state)) {
    where.state = state as PaymentState;
  }
  if (q) {
    where.OR = [
      { order: { reference: { contains: q, mode: "insensitive" } } },
      { paymentReference: { contains: q, mode: "insensitive" } },
      { transactionReference: { contains: q, mode: "insensitive" } },
      { invoiceReference: { contains: q, mode: "insensitive" } },
    ];
  }

  const payments = await prisma.payment.findMany({
    where,
    include: {
      order: { select: { id: true, reference: true } },
      settlement: true,
    },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  // Money held by Confirmly never gets a settlement event, so the wallet entry
  // is what shows the merchant has it.
  const inWallet = new Set(
    (
      await prisma.walletLedgerEntry.findMany({
        where: {
          type: "PAYMENT_CREDIT",
          paymentId: {
            in: payments
              .filter((p) => !p.koraSplitRef && !p.subAccountCodeSnapshot)
              .map((p) => p.id),
          },
        },
        select: { paymentId: true },
      })
    ).map((entry) => entry.paymentId)
  );
  const usesKora = activeGateway() === "KORA";
  const subaccountsEnabled = env().MONNIFY_SUBACCOUNT_ENABLED;
  const platformRouted = payments.filter(
    (p) => p.routedToPlatform && p.provider === "MONNIFY"
  ).length;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold tracking-tight text-ink-900">Money</h1>
      <SectionTabs label="Money" tabs={MONEY_TABS} />

      {(!usesKora && !subaccountsEnabled) || platformRouted > 0 ? (
        <div className="flex items-start gap-3 rounded-card border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
          <p>
            Confirmly is holding your payments for now. Withdraw them under Withdrawals.
          </p>
        </div>
      ) : null}

      <Card>
        <form method="GET" className="flex flex-col gap-3 sm:flex-row">
          <input
            type="search"
            name="q"
            defaultValue={q ?? ""}
            placeholder="Search payments"
            aria-label="Search payments"
            className="flex-1 rounded-lg border border-ink-900/10 bg-surface px-3 py-2 text-sm"
          />
          <select
            name="state"
            defaultValue={state ?? ""}
            aria-label="Filter by payment state"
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

        {payments.length === 0 ? (
          <div className="mt-6">
            <EmptyState
              title={q || state ? "No payments match" : "No payments yet"}
              hint="Payments from WhatsApp orders appear here."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-ink-900/10 text-sm text-ink-500">
                  <th className="py-2 pr-4 font-semibold">Order</th>
                  <th className="hidden py-2 pr-4 font-semibold sm:table-cell">Customer paid</th>
                  <th className="hidden py-2 pr-4 font-semibold sm:table-cell">Fee</th>
                  <th className="py-2 pr-4 font-semibold">You get</th>
                  <th className="hidden py-2 pr-4 font-semibold sm:table-cell">Status</th>
                  <th className="py-2 font-semibold">Where it is</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-900/5">
                {payments.map((payment) => (
                  <tr key={payment.id} className="hover:bg-brand-50/40">
                    <td className="py-3 pr-4">
                      <Link
                        href={`/dashboard/orders/${payment.order.id}`}
                        className="font-mono font-semibold text-brand-700 hover:underline"
                      >
                        {payment.order.reference}
                      </Link>
                    </td>
                    <td className="hidden py-3 pr-4 tabular-nums sm:table-cell">
                      {formatNaira(
                        payment.settlement?.grossAmountKobo ??
                          payment.expectedAmountKobo
                      )}
                    </td>
                    <td className="hidden py-3 pr-4 tabular-nums text-ink-500 sm:table-cell">
                      {formatNaira(payment.settlement?.feeKobo ?? payment.platformFeeKobo)}
                    </td>
                    <td className="py-3 pr-4 tabular-nums">
                      {payment.settlement
                        ? formatNaira(payment.settlement.netAmountKobo)
                        : "—"}
                    </td>
                    <td className="hidden py-3 pr-4 sm:table-cell">
                      <Badge tone={stateTone(payment.state)}>
                        {stateLabel(payment.state)}
                      </Badge>
                    </td>
                    <td className="py-3 text-ink-700">
                      {payment.provider === "DEMO"
                        ? "Demo"
                        : payment.state !== "PAID" || !payment.settlement
                          ? "—"
                          : payment.settlement.state === "SETTLED"
                            ? "In your bank"
                            : payment.settlement.state === "FAILED"
                              ? "Not sent. Contact us."
                              : inWallet.has(payment.id)
                                ? "In your wallet"
                                : "On its way"}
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
