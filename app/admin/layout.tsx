import Link from "next/link";
import { redirect } from "next/navigation";
import { getAdminSession } from "@/lib/auth";
import { logoutAction } from "@/app/(auth)/login/actions";
import { AdminMobileNav, AdminNav } from "./admin-nav";
import { ConfirmlyMark } from "@/components/logo";

export const metadata = { title: "Admin · Confirmly" };

/**
 * Platform admin console. Cross-tenant, so the gate is strict: only an email on
 * the ADMIN_EMAILS allowlist may enter (middleware blocks it too, defence in
 * depth). This layout is the authoritative check.
 */
export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getAdminSession();
  if (!session) redirect("/dashboard");

  const identity = (
    <>
      <Link href="/admin" aria-label="Admin home" className="flex items-center gap-2.5">
        <ConfirmlyMark className="h-7 w-7" />
        <span className="text-sm font-bold tracking-tight">Confirmly admin</span>
      </Link>
      <p className="mt-2 text-xs text-ink-500">Changes here affect real stores.</p>
    </>
  );

  const account = (
    <>
      <Link
        href="/dashboard"
        className="block w-full rounded-xl px-3 py-2.5 text-sm font-medium text-ink-700 transition hover:bg-ink-900/5 hover:text-ink-900"
      >
        ← My store
      </Link>
      <form action={logoutAction}>
        <button
          type="submit"
          className="w-full rounded-xl px-3 py-2.5 text-left text-sm font-medium text-ink-700 transition hover:bg-ink-900/5 hover:text-ink-900"
        >
          Sign out
          <span className="block truncate text-[11px] font-normal text-ink-500">
            {session.email}
          </span>
        </button>
      </form>
    </>
  );

  return (
    <div className="flex min-h-screen flex-col lg:flex-row">
      {/* ------------------------------------------ desktop sidebar (lg+) */}
      <aside className="hidden border-r border-ink-900/10 bg-white lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-64 lg:shrink-0 lg:flex-col">
        <div className="p-5">{identity}</div>
        <div className="min-h-0 flex-1 overflow-y-auto pb-2">
          <AdminNav />
        </div>
        <div className="space-y-1 border-t border-ink-900/10 p-3">{account}</div>
      </aside>

      {/* ------------------------------------------ mobile top bar (< lg) */}
      <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-ink-900/10 bg-white/95 px-4 py-3 backdrop-blur-md lg:hidden">
        <Link href="/admin" aria-label="Admin home" className="flex min-w-0 items-center gap-2.5">
          <ConfirmlyMark className="h-7 w-7 shrink-0" />
          <span className="truncate text-sm font-bold tracking-tight">Confirmly admin</span>
        </Link>
        <AdminMobileNav header={identity} footer={account} />
      </header>

      <div className="min-w-0 flex-1 bg-white">
        <main className="app-shell mx-auto w-full max-w-6xl p-4 sm:p-6 lg:p-8">
          {children}
        </main>
      </div>
    </div>
  );
}
