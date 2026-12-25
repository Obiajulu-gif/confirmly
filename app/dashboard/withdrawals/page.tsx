import { redirect } from "next/navigation";
import { requireMerchantRole, BusinessAccessError } from "@/lib/authz/business-access";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { formatNaira } from "@/lib/money";
import { AUTO_PAYOUT_DAILY_KOBO, PAYOUT_FEE_KOBO } from "@/lib/payments/fees";
import { activeGateway } from "@/lib/payments/gateway";
import { walletSummary } from "@/lib/business/service";
import { Badge, Card, EmptyState, StatCard } from "@/components/ui";
import { MONEY_TABS, SectionTabs } from "@/components/section-tabs";
import { WithdrawForm } from "./withdraw-form";

export const dynamic = "force-dynamic";

const WITHDRAWAL_STATUS = {
  REQUESTED: "Being checked",
  PROCESSING: "On its way",
  COMPLETED: "Paid",
  FAILED: "Not paid",
  REVERSED: "Returned",
} as const;

export const metadata = { title: "Withdrawals" };

export default async function WithdrawalsPage() {
  const session = await requireMerchantRole().catch((err) => {
    if (err instanceof BusinessAccessError) return null;
    throw err;
  });
  if (!session) redirect("/dashboard");

  const [wallet, withdrawals] = await Promise.all([
    walletSummary(session.businessId),
    prisma.withdrawal.findMany({
      where: { businessId: session.businessId },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
  ]);

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold tracking-tight text-ink-900">Money</h1>
      <SectionTabs label="Money" tabs={MONEY_TABS} />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
        <StatCard label="You can withdraw" value={formatNaira(wallet.availableKobo)} />
        <StatCard label="On its way" value={formatNaira(wallet.pendingWithdrawalKobo)} />
        <StatCard label="Withdrawn so far" value={formatNaira(wallet.withdrawnKobo)} />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Withdraw">
          <WithdrawForm
            availableNaira={formatNaira(wallet.availableKobo)}
            feeNaira={activeGateway() === "KORA" ? formatNaira(PAYOUT_FEE_KOBO) : null}
          />
        </Card>

        {wallet.perBranch.length > 1 ? (
          <Card title="Sales by branch">
            <ul className="divide-y divide-ink-900/5 text-sm">
              {wallet.perBranch.map((b) => (
                <li key={b.branchId} className="flex items-center justify-between gap-3 py-2">
                  <span className="min-w-0 truncate text-ink-700">{b.name}</span>
                  <span className="font-medium tabular-nums">{formatNaira(b.amountKobo)}</span>
                </li>
              ))}
            </ul>
          </Card>
        ) : null}
      </div>

      <Card title="History">
        {withdrawals.length === 0 ? (
          <EmptyState title="No withdrawals yet" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-sm">
              <thead>
                <tr className="border-b border-ink-900/10 text-sm text-ink-500">
                  <th className="py-2 pr-4 font-semibold">Reference</th>
                  <th className="py-2 pr-4 font-semibold">Amount</th>
                  <th className="py-2 pr-4 font-semibold">Bank</th>
                  <th className="py-2 pr-4 font-semibold">Date</th>
                  <th className="py-2 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-900/5">
                {withdrawals.map((w) => (
                  <tr key={w.id}>
                    <td className="py-3 pr-4 font-mono text-xs text-ink-700">{w.reference}</td>
                    <td className="py-3 pr-4 font-medium tabular-nums">{formatNaira(w.amountKobo)}</td>
                    <td className="py-3 pr-4 text-ink-600">{w.destinationMasked ?? "—"}</td>
                    <td className="py-3 pr-4 text-xs tabular-nums text-ink-500">
                      {w.createdAt.toLocaleDateString("en-NG", { dateStyle: "medium" })}
                    </td>
                    <td className="py-3">
                      <Badge
                        tone={
                          w.status === "COMPLETED"
                            ? "success"
                            : w.status === "FAILED"
                              ? "danger"
                              : "warning"
                        }
                      >
                        {WITHDRAWAL_STATUS[w.status]}
                      </Badge>
                      {w.status === "FAILED" && w.failureReason ? (
                        <p className="mt-1 max-w-56 text-xs text-ink-500">
                          {w.failureReason} The money is back in your balance.
                        </p>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <p className="text-xs text-ink-500">
        {activeGateway() === "KORA" && env().KORA_AUTO_PAYOUT_ENABLED
          ? `Most withdrawals are sent straight away. We check the first one to a new bank account, and any past ${formatNaira(AUTO_PAYOUT_DAILY_KOBO)} in a day.`
          : "We check each withdrawal before sending it."}{" "}
        If a payout fails, the money comes back to your balance.
      </p>
    </div>
  );
}
