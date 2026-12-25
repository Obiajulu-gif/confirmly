"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  MessagesSquare,
  Package,
  QrCode,
  Receipt,
  Settings,
  Smartphone,
  Store,
  Wallet,
} from "lucide-react";
import type { BusinessRole } from "@/lib/authz/policy";

export type NavItem = {
  href: string;
  label: string;
  icon: typeof LayoutDashboard;
  exact?: boolean;
  merchantOnly?: boolean;
  /**
   * Pinned to the mobile bottom tab bar (with this shorter label). Tab pages
   * are left out of the mobile "More" sidebar so no page is listed twice.
   */
  tab?: string;
  /** Other pages reached through this entry's section tabs. */
  also?: string[];
};

/** Single source for every dashboard nav surface (sidebar, tabs, drawer). */
export const dashboardLinks: NavItem[] = [
  { href: "/dashboard", label: "Home", icon: LayoutDashboard, exact: true, tab: "Home" },
  { href: "/dashboard/orders", label: "Orders", icon: Receipt, tab: "Orders" },
  { href: "/dashboard/conversations", label: "Chats", icon: MessagesSquare, tab: "Chats" },
  { href: "/dashboard/products", label: "Products", icon: Package, tab: "Products", also: ["/dashboard/inventory", "/dashboard/delivery"] },
  { href: "/dashboard/payments", label: "Money", icon: Wallet, merchantOnly: true, also: ["/dashboard/withdrawals", "/dashboard/settlement"] },
  { href: "/dashboard/storefront", label: "Share store", icon: QrCode },
  { href: "/dashboard/whatsapp", label: "WhatsApp number", icon: Smartphone, merchantOnly: true },
  { href: "/dashboard/branches", label: "Team", icon: Store, merchantOnly: true, also: ["/dashboard/agents"] },
  { href: "/dashboard/settings", label: "Settings", icon: Settings, merchantOnly: true },
];

export function visibleLinks(role: BusinessRole): NavItem[] {
  return dashboardLinks.filter((l) => role === "MERCHANT" || !l.merchantOnly);
}

export function isActive(
  link: Pick<NavItem, "href" | "exact" | "also">,
  pathname: string
): boolean {
  if (link.exact) return pathname === link.href;
  return [link.href, ...(link.also ?? [])].some((href) => pathname.startsWith(href));
}

/**
 * Vertical link list. `variant="sidebar"` is the full desktop list;
 * `variant="drawer"` is the mobile "More" list, which skips tab-bar pages.
 */
export function NavLinks({
  role,
  variant = "sidebar",
  onNavigate,
}: {
  role: BusinessRole;
  variant?: "sidebar" | "drawer";
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const items = visibleLinks(role).filter((l) => variant === "sidebar" || !l.tab);
  return (
    <nav
      aria-label={variant === "sidebar" ? "Dashboard navigation" : "More pages"}
      className="relative flex flex-col gap-1 px-3"
    >
      {items.map((link) => {
        const Icon = link.icon;
        const active = isActive(link, pathname);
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
