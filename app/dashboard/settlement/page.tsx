import { redirect } from "next/navigation";
import { Landmark } from "lucide-react";
import { getMerchantSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { MERCHANT_STATUS, koraSetupStatus } from "@/lib/merchants/kora-status";
import { activeGateway, getSettlementBanks } from "@/lib/payments/gateway";
import type { Bank } from "@/lib/payments/types";
import { Badge, Card, EmptyState } from "@/components/ui";
import type { SubaccountStatus } from "@prisma/client";
import { MONEY_TABS, SectionTabs } from "@/components/section-tabs";
import { ReplaceAccountForm } from "./replace-form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Bank account" };

const FALLBACK_BANKS: Bank[] = [
  { name: "Access Bank", code: "044" },
  { name: "Guaranty Trust Bank", code: "058" },
  { name: "First Bank of Nigeria", code: "011" },
  { name: "Kuda Microfinance Bank", code: "50211" },
  { name: "Moniepoint MFB", code: "50515" },
  { name: "Opay Digital Services", code: "999992" },
  { name: "United Bank For Africa", code: "033" },
  { name: "Zenith Bank", code: "057" },
];

const ACCOUNT_STATUS: Record<SubaccountStatus, string> = {
  NOT_CREATED: "Not set up yet",
  ACTIVATION_REQUIRED: "Not active yet",
  ACTIVE: "Ready",
  FAILED: "Problem",
  REPLACED: "Replaced",
};

function statusTone(
  status: string
): "success" | "warning" | "danger" | "neutral" {
  if (status === "ACTIVE" || status === "VALIDATED") return "success";
  if (status === "ACTIVATION_REQUIRED" || status === "PENDING_VALIDATION")
    return "warning";
  if (status === "FAILED" || status === "VALIDATION_FAILED") return "danger";
  return "neutral";
}

export default async function SettlementPage() {
  const session = await getMerchantSession();
  if (!session) redirect("/login");

  const profiles = await prisma.merchantPaymentProfile.findMany({
    where: { merchantId: session.merchantId },
    orderBy: { createdAt: "desc" },
  });
  const usesKora = activeGateway() === "KORA";
  // Kora: show the newest account (the one being set up, or in use when READY).
  // A previous READY account keeps receiving money until that one is approved.
  const active =
    (usesKora
      ? profiles.find((p) => p.subaccountStatus !== "REPLACED")
      : profiles.find((p) => p.active)) ??
    profiles[0] ??
    null;
  const koraStatus = usesKora && active ? koraSetupStatus(active) : null;
  const stillUsed = usesKora
    ? (profiles.find(
        (p) => p.active && p.koraStatus === "READY" && p.id !== active?.id
      ) ?? null)
    : null;
  const history = profiles.filter(
    (p) => p.id !== active?.id && p.id !== stillUsed?.id
  );

  let banks = FALLBACK_BANKS;
  try {
    banks = await getSettlementBanks();
  } catch {
    banks = FALLBACK_BANKS;
  }

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold tracking-tight text-ink-900">Money</h1>
      <SectionTabs label="Money" tabs={MONEY_TABS} />

      <Card title="Your bank account">
        {!active ? (
          <EmptyState
            title="No bank account yet"
            hint="Add one below so we can pay you."
          />
        ) : (
          <dl className="grid gap-4 sm:grid-cols-2">
            <div>
              <dt className="text-sm text-ink-500">Bank</dt>
              <dd className="mt-1 flex items-center gap-2 font-semibold text-ink-900">
                <Landmark className="h-4 w-4 text-brand-700" aria-hidden />
                {active.bankName}
              </dd>
            </div>
            <div>
              <dt className="text-sm text-ink-500">
                Account number
              </dt>
              <dd className="mt-1 font-mono font-semibold text-ink-900">
                {active.accountNumberMasked}
              </dd>
            </div>
            <div>
              <dt className="text-sm text-ink-500">
                Account name
              </dt>
              <dd className="mt-1 font-semibold text-ink-900">
                {active.accountName ?? "Not confirmed yet"}
              </dd>
            </div>
            <div>
              <dt className="text-sm text-ink-500">
                Status
              </dt>
              <dd className="mt-1">
                {koraStatus ? (
                  <Badge tone={MERCHANT_STATUS[koraStatus].tone}>
                    {MERCHANT_STATUS[koraStatus].label}
                  </Badge>
                ) : (
                  <Badge tone={statusTone(active.subaccountStatus)}>
                    {ACCOUNT_STATUS[active.subaccountStatus]}
                  </Badge>
                )}
              </dd>
            </div>
          </dl>
        )}
        {koraStatus === "WAITING" || koraStatus === "ADDED" ? (
          <p className="mt-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-200">
            We&apos;re setting up this account. You don&apos;t need to do anything.
          </p>
        ) : null}
        {koraStatus === "PROBLEM" ? (
          <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800 ring-1 ring-red-200">
            {active?.koraProblem ?? "We couldn't set up this account."} You can
            replace the account below.
          </p>
        ) : null}
        {stillUsed ? (
          <p className="mt-4 text-sm text-ink-700">
            Your previous account, {stillUsed.bankName}{" "}
            <span className="font-mono">{stillUsed.accountNumberMasked}</span>, stays
            in use until this one is ready.
          </p>
        ) : null}
        {!usesKora && active?.subaccountStatus === "ACTIVATION_REQUIRED" ? (
          <p className="mt-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-200">
            This account isn&apos;t active yet. Confirmly holds your payments until it is.
          </p>
        ) : null}
      </Card>

      <Card title={active ? "Change bank account" : "Add a bank account"}>
        <ReplaceAccountForm banks={banks} usesKora={usesKora} hasAccount={active !== null} />
      </Card>

      {history.length > 0 ? (
        <Card title="Old accounts">
          <ul className="divide-y divide-ink-900/5">
            {history.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                <span className="text-ink-700">
                  {p.bankName} · <span className="font-mono">{p.accountNumberMasked}</span>
                  {p.accountName ? ` · ${p.accountName}` : ""}
                </span>
                <span className="flex items-center gap-2">
                  <span className="text-xs text-ink-500">
                    {p.createdAt.toLocaleDateString("en-NG")}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </div>
  );
}
