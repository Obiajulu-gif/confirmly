"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  Banknote,
  Menu,
  LayoutDashboard,
  Store,
  Package,
  Users,
  Receipt,
} from "lucide-react";
import { NavDrawer } from "@/components/nav-drawer";

const links: Array<{
  href: string;
  label: string;
  icon: typeof LayoutDashboard;
  exact?: boolean;
  /** Other pages reached through this entry's section tabs. */
  also?: string[];
}> = [
  { href: "/admin", label: "Home", icon: LayoutDashboard, exact: true },
  { href: "/admin/merchants", label: "Merchants", icon: Store },
  { href: "/admin/orders", label: "Orders", icon: Receipt },
  { href: "/admin/payouts", label: "Payouts", icon: Banknote },
  { href: "/admin/customers", label: "Customers", icon: Users, also: ["/admin/leads"] },
  { href: "/admin/products", label: "Products", icon: Package },
  { href: "/admin/integrations", label: "System", icon: Activity, also: ["/admin/sessions"] },
];

export function AdminNav({ onNavigate }: { onNavigate?: () => void } = {}) {
  const pathname = usePathname();
  return (
    <nav aria-label="Admin navigation" className="relative flex flex-col gap-1 px-3">
      {links.map((link) => {
        const Icon = link.icon;
        const active = link.exact
          ? pathname === link.href
          : [link.href, ...(link.also ?? [])].some((href) => pathname.startsWith(href));
        return (
          <Link
            key={link.href}
            href={link.href}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            className={`group flex items-center gap-2.5 whitespace-nowrap rounded-xl px-3.5 py-2.5 text-sm font-medium transition-all ${
              active
                ? "bg-brand-50 text-brand-800"
                : "text-ink-700 hover:bg-ink-900/5 hover:text-ink-900"
            }`}
          >
            <Icon
              aria-hidden="true"
              className={`h-4 w-4 shrink-0 transition ${active ? "opacity-100" : "opacity-60 group-hover:opacity-100"}`}
            />
            <span className="truncate">{link.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

/**
 * Phone navigation for the admin console: a menu button (placed in the mobile
 * top bar) that opens a drawer with every admin page plus the account actions.
 */
export function AdminMobileNav({ header, footer }: { header: ReactNode; footer: ReactNode }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Open admin menu"
        aria-haspopup="dialog"
        aria-expanded={open}
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-ink-900/10 text-ink-700 transition hover:bg-ink-900/5"
      >
        <Menu className="h-5 w-5" aria-hidden />
      </button>
      <NavDrawer open={open} onClose={close} label="Admin menu">
        <div className="border-b border-ink-900/10 p-5 pr-14">{header}</div>
        <div className="py-3">
          <AdminNav onNavigate={close} />
        </div>
        <div className="mt-auto space-y-1 border-t border-ink-900/10 p-3">{footer}</div>
      </NavDrawer>
    </>
  );
}
