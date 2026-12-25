import { TriangleAlert } from "lucide-react";
import { Badge, Card, EmptyState, StatCard } from "@/components/ui";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { koraNairaBalance } from "@/lib/kora/transfers";
import { accountNameLooksDifferent } from "@/lib/merchants/kora-status";
import { formatNaira } from "@/lib/money";
import { AUTOMATIC } from "@/lib/payments/kora-transfers";
import { CheckButton, RefundForm, WithdrawalForms } from "./forms";

export const dynamic = "force-dynamic";
export const metadata = { title: "Admin · Payouts and refunds" };

const STATUS = {
  REQUESTED: { label: "Requested", tone: "warning" },
  PROCESSING: { label: "On its way", tone: "info" },
  COMPLETED: { label: "Paid", tone: "success" },
  FAILED: { label: "Not paid", tone: "danger" },
  REVERSED: { label: "Reversed", tone: "danger" },
} as const;

const when = (date: Date) =>
  date.toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos" });

export default async function AdminPayoutsPage() {
  const { KORA_SECRET_KEY: key, KORA_SPLIT_ENABLED: splits, KORA_AUTO_PAYOUT_ENABLED: auto } = env();
  const include = {
    business: { select: { name: true } },
    requestedBy: { select: { name: true } },
  } as const;
  const [balance, open, closed, refunds] = await Promise.all([
    key ? koraNairaBalance().catch(() => null) : null,
    prisma.withdrawal.findMany({
      where: { status: { in: ["REQUESTED", "PROCESSING"] } },
      orderBy: { createdAt: "asc" },
      include,
      take: 100,
    }),
    prisma.withdrawal.findMany({
      where: { status: { in: ["COMPLETED", "FAILED", "REVERSED"] } },
      orderBy: { updatedAt: "desc" },
      include,
      take: 30,
    }),
    prisma.refund.findMany({
      orderBy: { createdAt: "desc" },
      include: { payment: { select: { order: { select: { reference: true } } } } },
      take: 30,
    }),
  ]);
  const profiles = new Map(
    (
      await prisma.merchantPaymentProfile.findMany({
        where: { id: { in: open.flatMap((w) => w.payoutProfileId ?? []) } },
        select: { id: true, accountName: true },
      })
    ).map((p) => [p.id, p.accountName])
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold tracking-tight text-ink-900">Payouts</h1>
        {key ? (
          <Badge tone={key.startsWith("sk_test_") ? "info" : "warning"}>
            {key.startsWith("sk_test_") ? "Test mode" : "Live: real money"}
          </Badge>
        ) : (
          <Badge tone="danger">Payments aren&apos;t connected</Badge>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Balance"
          value={balance ? formatNaira(balance.availableKobo) : "Unavailable"}
          sub="Ready to send"
        />
        <StatCard
          label="Not settled yet"
          value={balance ? formatNaira(balance.pendingKobo) : "Unavailable"}
          sub="Not ready to send yet"
        />
        <StatCard
          label="Split payments"
          value={splits ? "On" : "Off"}
          sub={splits ? "Sales go to merchants' banks" : "Sales go to merchants' wallets"}
        />
        <StatCard
          label="Automatic payouts"
          value={auto ? "On" : "Off"}
          sub={auto ? "Unusual ones wait here" : "Every withdrawal waits here"}
        />
      </div>

      <Card title={`Withdrawals to handle (${open.length})`}>
        {open.length === 0 ? (
          <EmptyState title="No withdrawals waiting" />
        ) : (
          <ul className="divide-y divide-ink-900/5">
            {open.map((w) => {
              const accountName = w.payoutProfileId ? profiles.get(w.payoutProfileId) : null;
              return (
                <li key={w.id} className="py-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-medium text-ink-900">
                        {w.business.name} · {formatNaira(w.amountKobo - w.feeKobo)}
                      </p>
                      <p className="mt-1 text-sm text-ink-700">
                        {w.destinationMasked ?? "No bank account"} ·{" "}
                        {accountName ?? "Name not confirmed by the bank"}
                      </p>
                      <p className="mt-1 text-xs text-ink-500">
                        <span className="font-mono">{w.reference}</span> · asked for by{" "}
                        {w.requestedBy.name}, {when(w.createdAt)} · {formatNaira(w.amountKobo)} less{" "}
                        {formatNaira(w.feeKobo)} fee
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <Badge tone={STATUS[w.status].tone}>{STATUS[w.status].label}</Badge>
                      {w.status === "PROCESSING" ? <CheckButton id={w.id} kind="payout" /> : null}
                    </div>
                  </div>
                  {accountName &&
                  accountNameLooksDifferent(accountName, [w.business.name, w.requestedBy.name]) ? (
                    <p className="mt-2 flex items-start gap-2 text-sm text-amber-900">
                      <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden />
                      The account name doesn&apos;t match the business or owner name. Check with
                      the merchant before sending.
                    </p>
                  ) : null}
                  {w.failureReason ? (
                    <p className="mt-2 text-sm text-red-700">{w.failureReason}</p>
                  ) : null}
                  {w.status === "REQUESTED" ? (
                    <WithdrawalForms id={w.id} payout={formatNaira(w.amountKobo - w.feeKobo)} />
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <Card title="Refund a customer">
        <RefundForm />
      </Card>

      <Card title="Recent refunds">
        {refunds.length === 0 ? (
          <EmptyState title="No refunds yet" />
        ) : (
          <ul className="divide-y divide-ink-900/5 text-sm">
            {refunds.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div>
                  <p className="text-ink-900">
                    <span className="font-mono">{r.payment.order.reference}</span> ·{" "}
                    {formatNaira(r.amountKobo)}
                  </p>
                  <p className="text-xs text-ink-500">
                    {r.reason} · {when(r.createdAt)}
                  </p>
                  {r.failureReason ? <p className="text-red-700">{r.failureReason}</p> : null}
                </div>
                <div className="flex items-center gap-3">
                  <Badge
                    tone={
                      r.status === "COMPLETED" ? "success" : r.status === "FAILED" ? "danger" : "info"
                    }
                  >
                    {r.status === "COMPLETED"
                      ? "Refunded"
                      : r.status === "FAILED"
                        ? "Not refunded"
                        : "On its way"}
                  </Badge>
                  {r.status === "PROCESSING" ? <CheckButton id={r.id} kind="refund" /> : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title="Finished">
        {closed.length === 0 ? (
          <EmptyState title="Nothing finished yet" />
        ) : (
          <ul className="divide-y divide-ink-900/5 text-sm">
            {closed.map((w) => (
              <li key={w.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div>
                  <p className="text-ink-900">
                    {w.business.name} · {formatNaira(w.amountKobo - w.feeKobo)}
                  </p>
                  <p className="text-xs text-ink-500">
                    <span className="font-mono">{w.reference}</span> · {w.destinationMasked ?? ""} ·{" "}
                    {when(w.completedAt ?? w.updatedAt)}
                    {w.providerFeeKobo === null
                      ? ""
                      : ` · Fee ${formatNaira(w.providerFeeKobo)}`}
                    {w.sentBy ? ` · sent by ${w.sentBy === AUTOMATIC ? "Confirmly automatically" : w.sentBy}` : ""}
                  </p>
                  {w.failureReason ? <p className="text-red-700">{w.failureReason}</p> : null}
                </div>
                <Badge tone={STATUS[w.status].tone}>{STATUS[w.status].label}</Badge>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
