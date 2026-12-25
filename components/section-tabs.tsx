"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/** Small tabs joining a few related pages under one menu entry. */
export function SectionTabs({
  label,
  tabs,
}: {
  label: string;
  tabs: ReadonlyArray<{ href: string; label: string }>;
}) {
  const pathname = usePathname();
  return (
    <nav aria-label={label} className="flex gap-6 overflow-x-auto border-b border-ink-900/10">
      {tabs.map((tab) => {
        const active = pathname === tab.href || pathname.startsWith(`${tab.href}/`);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={`-mb-px whitespace-nowrap border-b-2 py-2.5 text-sm font-semibold transition ${
              active
                ? "border-brand-600 text-brand-700"
                : "border-transparent text-ink-500 hover:text-ink-900"
            }`}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}

export const MONEY_TABS = [
  { href: "/dashboard/payments", label: "Payments" },
  { href: "/dashboard/withdrawals", label: "Withdrawals" },
  { href: "/dashboard/settlement", label: "Bank account" },
] as const;

export const PRODUCT_TABS = [
  { href: "/dashboard/products", label: "Products" },
  { href: "/dashboard/inventory", label: "Stock" },
  { href: "/dashboard/delivery", label: "Delivery" },
] as const;

export const TEAM_TABS = [
  { href: "/dashboard/branches", label: "Branches" },
  { href: "/dashboard/agents", label: "Staff" },
] as const;

export const ADMIN_CUSTOMER_TABS = [
  { href: "/admin/customers", label: "Customers" },
  { href: "/admin/leads", label: "Sign-ups" },
] as const;

export const ADMIN_SYSTEM_TABS = [
  { href: "/admin/integrations", label: "Connections" },
  { href: "/admin/sessions", label: "WhatsApp numbers" },
] as const;
