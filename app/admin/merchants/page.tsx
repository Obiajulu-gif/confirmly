import Link from "next/link";
import { prisma } from "@/lib/db";
import { Badge, Card, EmptyState } from "@/components/ui";
import { latestPayoutAccounts } from "@/lib/merchants/kora-accounts";
import {
  ADMIN_STATUS,
  accountNameLooksDifferent,
  koraSetupStatus,
} from "@/lib/merchants/kora-status";
import { activeGateway } from "@/lib/payments/gateway";
import { setMerchantActive } from "../actions";
import { KoraSetupItem } from "./kora-setup-item";

export const dynamic = "force-dynamic";
export const metadata = { title: "Admin · Merchants" };

function waitingFor(since: Date): string {
  const hours = Math.floor((Date.now() - since.getTime()) / 3_600_000);
  if (hours < 1) return "Waiting under an hour";
  if (hours < 48) return `Waiting ${hours} ${hours === 1 ? "hour" : "hours"}`;
  return `Waiting ${Math.floor(hours / 24)} days`;
}

export default async function AdminMerchantsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const { q } = await searchParams;
  const merchants = await prisma.merchant.findMany({
    where: q
      ? {
          OR: [
            { name: { contains: q, mode: "insensitive" } },
            { storeCode: { contains: q, mode: "insensitive" } },
            { email: { contains: q, mode: "insensitive" } },
          ],
        }
      : undefined,
    orderBy: { createdAt: "desc" },
    include: {
      _count: { select: { products: true, orders: true, customers: true } },
    },
    take: 200,
  });

  // Kora payout accounts are added by hand, so only then is there a list.
  const usesKora = activeGateway() === "KORA";
  const accounts = usesKora ? await latestPayoutAccounts() : [];
  const accountByMerchant = new Map(accounts.map((a) => [a.merchantId, a]));
  const queue = accounts
    .filter((a) => koraSetupStatus(a) !== "READY")
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold tracking-tight text-ink-900">
        Merchants
      </h1>

      {usesKora ? (
        <Card title={`Bank accounts to set up (${queue.length})`}>
          {queue.length === 0 ? (
            <EmptyState title="Every payout account is set up" />
          ) : (
            <ul className="divide-y divide-ink-900/5">
              {queue.map((a) => (
                <KoraSetupItem
                  // Remount after a change so no revealed number lingers.
                  key={`${a.id}:${a.updatedAt.getTime()}`}
                  profileId={a.id}
                  store={a.merchant.name}
                  email={a.merchant.email}
                  bankName={a.bankName}
                  accountName={a.accountName}
                  accountNumberMasked={a.accountNumberMasked}
                  waiting={waitingFor(a.createdAt)}
                  status={koraSetupStatus(a)}
                  reference={a.koraSplitRef}
                  problem={a.koraProblem}
                  nameLooksDifferent={
                    a.accountName !== null &&
                    accountNameLooksDifferent(a.accountName, [
                      a.merchant.name,
                      a.merchant.memberships[0]?.user.name,
                    ])
                  }
                />
              ))}
            </ul>
          )}
        </Card>
      ) : null}

      <Card>
        <form method="GET" className="mb-4 flex gap-3">
          <input
            type="search"
            name="q"
            defaultValue={q ?? ""}
            placeholder="Search name, store code, email…"
            aria-label="Search merchants"
            className="min-w-0 flex-1 rounded-lg border border-ink-900/10 bg-surface px-3 py-2 text-sm"
          />
          <button
            type="submit"
            className="shrink-0 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
          >
            Search
          </button>
        </form>

        {merchants.length === 0 ? (
          <EmptyState title="No merchants match" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-sm">
              <thead>
                <tr className="border-b border-ink-900/10 text-sm text-ink-500">
                  <th className="py-2 pr-4 font-semibold">Store</th>
                  <th className="py-2 pr-4 font-semibold">Code</th>
                  <th className="py-2 pr-4 font-semibold">Products</th>
                  <th className="py-2 pr-4 font-semibold">Orders</th>
                  <th className="py-2 pr-4 font-semibold">Customers</th>
                  {usesKora ? (
                    <th className="py-2 pr-4 font-semibold">Payouts</th>
                  ) : null}
                  <th className="py-2 pr-4 font-semibold">Status</th>
                  <th className="py-2 font-semibold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-900/5">
                {merchants.map((merchant) => (
                  <tr key={merchant.id} className="hover:bg-brand-50/40">
                    <td className="py-3 pr-4">
                      <p className="font-medium text-ink-900">{merchant.name}</p>
                      <p className="text-xs text-ink-500">{merchant.email}</p>
                    </td>
                    <td className="py-3 pr-4 font-mono text-xs text-ink-700">
                      {merchant.storeCode}
                    </td>
                    <td className="py-3 pr-4 tabular-nums">
                      {merchant._count.products}
                    </td>
                    <td className="py-3 pr-4 tabular-nums">
                      {merchant._count.orders}
                    </td>
                    <td className="py-3 pr-4 tabular-nums">
                      {merchant._count.customers}
                    </td>
                    {usesKora ? (
                      <td className="py-3 pr-4">
                        <PayoutBadge account={accountByMerchant.get(merchant.id)} />
                      </td>
                    ) : null}
                    <td className="py-3 pr-4">
                      <Badge tone={merchant.active ? "success" : "neutral"}>
                        {merchant.active ? "Active" : "Inactive"}
                      </Badge>
                    </td>
                    <td className="py-3">
                      <form action={setMerchantActive}>
                        <input type="hidden" name="merchantId" value={merchant.id} />
                        <input
                          type="hidden"
                          name="active"
                          value={merchant.active ? "" : "true"}
                        />
                        <button
                          type="submit"
                          className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                            merchant.active
                              ? "border border-ink-900/15 text-ink-700 hover:bg-ink-900/5"
                              : "bg-brand-600 text-white hover:bg-brand-700"
                          }`}
                        >
                          {merchant.active ? "Deactivate" : "Activate"}
                        </button>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <p className="text-xs text-ink-500">
        Deactivating a merchant hides its store from WhatsApp customers. It is a
        soft change — orders and history are preserved and it can be reactivated
        anytime. Every toggle is written to the audit log.
      </p>
      <Link href="/admin" className="inline-block text-sm text-brand-700 hover:underline">
        ← Back to overview
      </Link>
    </div>
  );
}

function PayoutBadge({
  account,
}: {
  account: Parameters<typeof koraSetupStatus>[0] | undefined;
}) {
  if (!account) return <Badge>No bank account</Badge>;
  const status = ADMIN_STATUS[koraSetupStatus(account)];
  return <Badge tone={status.tone}>{status.label}</Badge>;
}
