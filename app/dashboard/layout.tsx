import Link from "next/link";
import { redirect } from "next/navigation";
import { LogOut } from "lucide-react";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { isDemoMode } from "@/lib/env";
import { getDashboardScope } from "@/lib/business/scope";
import { ConfirmlyLogo } from "@/components/logo";
import { logoutAction } from "@/app/(auth)/login/actions";
import { NavLinks } from "./nav-links";
import { MobileNav } from "./mobile-nav";
import { BranchSwitcher } from "./branch-switcher";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const authed = await getSession();
  if (!authed) redirect("/login?next=/dashboard");
  const scope = await getDashboardScope();
  if (!scope) redirect("/onboarding");

  const business = await prisma.business.findUnique({
    where: { id: scope.session.businessId },
    select: { name: true },
  });
  const isMerchant = scope.role === "MERCHANT";
  const activeBranch = scope.branches.find((b) => b.id === scope.activeBranchId);
  // With one store, show the name its owner can edit in Settings.
  const onlyStore = scope.branches.length === 1 ? scope.branches[0] : undefined;
  const businessName = onlyStore?.name ?? business?.name ?? "Business";

  /** Business identity + branch control; rendered in the desktop sidebar and the mobile drawer. */
  const identity = (switcherId: string) => (
    <div className="min-w-0">
      <p className="truncate text-sm font-medium text-ink-700">{businessName}</p>
      {isMerchant && scope.branches.length > 1 ? (
        <BranchSwitcher
          id={switcherId}
          branches={scope.branches}
          activeBranchId={scope.activeBranchId}
        />
      ) : !isMerchant && activeBranch ? (
        <p className="mt-1 truncate text-sm text-ink-500">{activeBranch.name}</p>
      ) : null}
    </div>
  );

  const signOut = (
    <form action={logoutAction}>
      <button
        type="submit"
        className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-ink-700 transition hover:bg-ink-900/5 hover:text-ink-900"
      >
        <LogOut className="h-4 w-4 shrink-0 opacity-60" aria-hidden />
        <span className="min-w-0">
          Sign out
          <span className="block truncate text-[11px] font-normal text-ink-500">
            {scope.session.email}
          </span>
        </span>
      </button>
    </form>
  );

  return (
    <div className="flex min-h-screen flex-col lg:flex-row">
      {/* ------------------------------------------ desktop sidebar (lg+) */}
      <aside className="hidden border-r border-ink-900/10 bg-white lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-64 lg:shrink-0 lg:flex-col">
        <div className="p-5">
          <Link href="/dashboard" aria-label="Dashboard home">
            <ConfirmlyLogo />
          </Link>
          <div className="mt-3">{identity("branch-switch")}</div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto pb-2">
          <NavLinks role={scope.role} />
        </div>
        <div className="border-t border-ink-900/10 p-3">{signOut}</div>
      </aside>

      {/* ------------------------------------------ mobile top bar (< lg) */}
      <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-ink-900/10 bg-white/95 px-4 py-3 backdrop-blur-md lg:hidden">
        <Link href="/dashboard" aria-label="Dashboard home" className="shrink-0">
          <ConfirmlyLogo />
        </Link>
        <p className="min-w-0 truncate text-sm font-medium text-ink-500">
          {activeBranch?.name ?? businessName}
        </p>
      </header>

      <div className="min-w-0 flex-1 bg-white">
        {isDemoMode() ? (
          <div className="border-b border-amber-300 bg-amber-100 px-4 py-2 text-center text-sm font-semibold text-amber-900">
            Demo mode: no real messages or payments.
          </div>
        ) : null}
        <main
          className="app-shell anim-fade-up mx-auto w-full max-w-6xl p-4 pb-28 sm:p-6 sm:pb-28 lg:p-8"
          style={{ "--d": "0.05s" } as React.CSSProperties}
        >
          {children}
        </main>
      </div>

      <MobileNav role={scope.role} header={identity("branch-switch-mobile")} footer={signOut} />
    </div>
  );
}
