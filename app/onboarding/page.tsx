import Link from "next/link";
import { redirect } from "next/navigation";
import {
  Building2,
  Check,
  Landmark,
  MessageSquareText,
  PackageOpen,
  ShieldCheck,
} from "lucide-react";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { getBusinessSession } from "@/lib/authz/business-access";
import { activeGateway, getSettlementBanks } from "@/lib/payments/gateway";
import type { Bank } from "@/lib/payments/types";
import { embeddedSignupConfigured } from "@/lib/whatsapp/embedded-signup";
import { CONNECT_OPEN_TO_ALL } from "@/lib/whatsapp/signup-events";
import { ConfirmlyLogo } from "@/components/logo";
import { SubmitButton } from "@/components/submit-button";
import { logoutAction } from "@/app/(auth)/login/actions";
import { identityRequired, needsIdentityCheck } from "@/lib/merchants/identity";
import { splitName } from "@/lib/merchants/names";
import { BusinessForm, IdentityForm, SettlementForm } from "./wizard-forms";
import { finishOnboardingAction, starterCatalogueAction } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Set up your business" };

/** Common Nigerian banks — fallback when the live bank list is unreachable. */
const FALLBACK_BANKS: Bank[] = [
  { name: "Access Bank", code: "044" },
  { name: "Fidelity Bank", code: "070" },
  { name: "First Bank of Nigeria", code: "011" },
  { name: "First City Monument Bank", code: "214" },
  { name: "Guaranty Trust Bank", code: "058" },
  { name: "Kuda Microfinance Bank", code: "50211" },
  { name: "Moniepoint MFB", code: "50515" },
  { name: "Opay Digital Services", code: "999992" },
  { name: "Palmpay", code: "999991" },
  { name: "Polaris Bank", code: "076" },
  { name: "Stanbic IBTC Bank", code: "221" },
  { name: "Sterling Bank", code: "232" },
  { name: "Union Bank of Nigeria", code: "032" },
  { name: "United Bank For Africa", code: "033" },
  { name: "Wema Bank", code: "035" },
  { name: "Zenith Bank", code: "057" },
];

const STEPS = [
  { key: "business", label: "Business", icon: Building2 },
  { key: "identity", label: "Identity", icon: ShieldCheck },
  { key: "bank", label: "Bank", icon: Landmark },
  { key: "products", label: "Products", icon: PackageOpen },
  { key: "store", label: "Store code", icon: MessageSquareText },
] as const;
type StepKey = (typeof STEPS)[number]["key"];

export default async function OnboardingPage() {
  const session = await getSession();
  if (!session) redirect("/login?next=/onboarding");

  // Determine wizard progress from the database, never from the browser.
  const merchant = session.merchantId
    ? await prisma.merchant.findUnique({
        where: { id: session.merchantId },
        include: {
          paymentProfiles: {
            orderBy: { createdAt: "desc" },
            take: 1,
          },
          _count: { select: { products: true, deliveryZones: true } },
        },
      })
    : null;

  let step: StepKey = "business";
  if (merchant) {
    const hasProfile = merchant.paymentProfiles.length > 0;
    const hasCatalogue =
      merchant._count.products > 0 && merchant._count.deliveryZones > 0;
    if (!merchant.onboardedAt && (await needsIdentityCheck(session.userId))) step = "identity";
    else if (!hasProfile) step = "bank";
    else if (!hasCatalogue) step = "products";
    else step = "store";
    // The dashboard sends anyone without a Business back here, so only leave
    // when there is one. Otherwise the last step is shown again and repairs it.
    if (
      merchant.onboardedAt &&
      hasProfile &&
      hasCatalogue &&
      (await getBusinessSession())
    ) {
      redirect("/dashboard");
    }
  }

  let banks = FALLBACK_BANKS;
  if (step === "bank") {
    try {
      banks = await getSettlementBanks();
    } catch {
      banks = FALLBACK_BANKS;
    }
  }

  const steps = STEPS.filter((s) => s.key !== "identity" || identityRequired());
  const current = steps.findIndex((s) => s.key === step);
  const owner =
    step === "identity"
      ? await prisma.user.findUnique({ where: { id: session.userId }, select: { name: true } })
      : null;
  const ownerName = splitName(owner?.name ?? "");
  const profile = merchant?.paymentProfiles[0] ?? null;
  const usesKora = activeGateway() === "KORA";
  const waNumber = env().WHATSAPP_PUBLIC_NUMBER?.replace(/\D/g, "") ?? "";
  const waLink =
    merchant && waNumber
      ? `https://wa.me/${waNumber}?text=${encodeURIComponent(`START ${merchant.storeCode}`)}`
      : null;

  return (
    <div className="min-h-screen bg-surface">
      <header className="border-b border-ink-900/5 bg-surface-raised">
        <div className="mx-auto flex h-16 w-full max-w-3xl items-center justify-between px-4">
          <Link href="/" aria-label="Confirmly home">
            <ConfirmlyLogo />
          </Link>
          <form action={logoutAction}>
            <button
              type="submit"
              className="text-sm font-medium text-ink-500 hover:text-ink-900"
            >
              Sign out
            </button>
          </form>
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl px-4 py-10">
        <h1 className="text-2xl font-bold tracking-tight text-ink-900">
          Set up your business
        </h1>
        <p className="mt-1 text-sm text-ink-500">
          {steps.length} short steps to start taking orders.
        </p>

        {/* Step indicator */}
        <ol className="mt-8 flex gap-2" aria-label="Onboarding progress">
          {steps.map((s, i) => {
            const Icon = s.icon;
            const stateClass =
              i < current
                ? "border-brand-500 bg-brand-50 text-brand-700"
                : i === current
                  ? "border-brand-600 bg-brand-600 text-white"
                  : "border-ink-900/10 bg-surface-raised text-ink-500";
            return (
              <li key={s.key} className="min-w-0 flex-1 text-center">
                <div
                  className={`mx-auto flex h-10 w-10 items-center justify-center rounded-full border-2 transition ${stateClass}`}
                  aria-current={i === current ? "step" : undefined}
                >
                  {i < current ? (
                    <Check className="h-5 w-5" aria-hidden />
                  ) : (
                    <Icon className="h-5 w-5" aria-hidden />
                  )}
                </div>
                <p className="mt-2 text-[11px] font-medium text-ink-500">
                  {s.label}
                </p>
              </li>
            );
          })}
        </ol>

        <div className="mt-8 rounded-card border border-ink-900/5 bg-surface-raised p-6 shadow-sm sm:p-8">
          {step === "business" ? (
            <>
              <h2 className="text-lg font-bold text-ink-900">
                Tell us about your business
              </h2>
              <p className="mb-6 mt-1 text-sm text-ink-500">
                This appears on receipts and your public store pages.
              </p>
              <BusinessForm email={session.email} />
            </>
          ) : null}

          {step === "identity" ? (
            <>
              <h2 className="text-lg font-bold text-ink-900">Confirm who you are</h2>
              <p className="mb-6 mt-1 text-sm text-ink-500">
                We need this before we can pay you. Your BVN or NIN is only used
                for this check, and we don&apos;t keep the full number. Your name
                should match your BVN or NIN, so change it if it&apos;s different.
              </p>
              <IdentityForm {...ownerName} />
            </>
          ) : null}

          {step === "bank" ? (
            <>
              <h2 className="text-lg font-bold text-ink-900">
                Where should we send your money?
              </h2>
              <p className="mb-6 mt-1 text-sm text-ink-500">
                Your bank will confirm the account name.
              </p>
              <SettlementForm banks={banks} />
            </>
          ) : null}

          {step === "products" && merchant ? (
            <>
              <h2 className="text-lg font-bold text-ink-900">
                Products and delivery
              </h2>
              <p className="mb-6 mt-1 text-sm text-ink-500">
                Start with sample products and Lagos delivery areas. You can change
                them later.
              </p>
              {usesKora && profile && profile.koraStatus !== "READY" ? (
                <p className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-200">
                  {profile.koraStatus === "PROBLEM"
                    ? `There's a problem with your bank account: ${profile.koraProblem ?? "check your details"}. You can change it under Money, then Bank account.`
                    : "We're setting up your bank account for payouts. You can keep going with your store."}
                </p>
              ) : null}
              {!usesKora && profile && profile.subaccountStatus !== "ACTIVE" ? (
                <p className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-200">
                  We&apos;re still setting up your bank account. You can keep going.
                </p>
              ) : null}
              <form action={starterCatalogueAction}>
                <SubmitButton busy="Adding…">Add sample products</SubmitButton>
              </form>
            </>
          ) : null}

          {step === "store" && merchant ? (
            <>
              <h2 className="text-lg font-bold text-ink-900">
                Your store code
              </h2>
              <p className="mb-6 mt-1 text-sm text-ink-500">
                Customers send this on WhatsApp to order from you.
              </p>
              <div className="rounded-xl border border-ink-900/10 bg-surface p-5 text-center">
                <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">
                  Customers send
                </p>
                <p className="mt-2 font-mono text-2xl font-bold text-brand-700">
                  START {merchant.storeCode}
                </p>
                {waLink ? (
                  <a
                    href={waLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-4 inline-block rounded-lg border border-brand-600 px-4 py-2 text-sm font-semibold text-brand-700 hover:bg-brand-50"
                  >
                    Try it on WhatsApp
                  </a>
                ) : (
                  <p className="mt-3 text-xs text-ink-500">
                    Your WhatsApp link will appear here soon.
                  </p>
                )}
              </div>
              <p className="mt-4 text-xs text-ink-500">
                Share link: {env().APP_URL}/start?store={merchant.storeCode}
              </p>

              {CONNECT_OPEN_TO_ALL && embeddedSignupConfigured() ? (
                <p className="mt-4 text-sm text-ink-500">
                  Prefer your own WhatsApp number?{" "}
                  <Link
                    href="/dashboard/whatsapp"
                    className="font-semibold text-brand-700 hover:underline"
                  >
                    Connect it
                  </Link>
                </p>
              ) : null}

              <form action={finishOnboardingAction} className="mt-6">
                <SubmitButton busy="Opening your dashboard…">Go to my dashboard</SubmitButton>
              </form>
            </>
          ) : null}
        </div>
      </main>
    </div>
  );
}
