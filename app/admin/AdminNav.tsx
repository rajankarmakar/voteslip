"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { useT } from "@/lib/i18n/client";

// The admin sidebar's links.

const svg = { width: 20, height: 20, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;

type Item = { href: string; label: "overview" | "users" | "settings" | "activity" | "backToApp"; icon: ReactNode };

const ITEMS: Item[] = [
  {
    href: "/admin",
    label: "overview",
    icon: (
      <svg {...svg}>
        <path d="M3 11l9-7 9 7" />
        <path d="M5 10v10h14V10" />
      </svg>
    ),
  },
  {
    href: "/admin/users",
    label: "users",
    icon: (
      <svg {...svg}>
        <circle cx="9" cy="8" r="3.5" />
        <path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5" />
        <path d="M16 4.6a3.5 3.5 0 0 1 0 6.8" />
        <path d="M18 14.8c1.9.7 3.1 2.4 3.5 5.2" />
      </svg>
    ),
  },
  {
    href: "/admin/settings",
    label: "settings",
    icon: (
      <svg {...svg}>
        <circle cx="12" cy="12" r="3" />
        <path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1" />
      </svg>
    ),
  },
  {
    href: "/admin/activity",
    label: "activity",
    icon: (
      <svg {...svg}>
        <path d="M6 3h9l4 4v14H6z" />
        <path d="M9 11h7M9 15h7M9 7h3" />
      </svg>
    ),
  },
];

const BACK: Item = {
  href: "/",
  label: "backToApp",
  icon: (
    <svg {...svg}>
      <path d="M15 6l-6 6 6 6" />
    </svg>
  ),
};

function NavLink({ item, on }: { item: Item; on: boolean }) {
  const t = useT();
  return (
    <Link
      href={item.href}
      aria-current={on ? "page" : undefined}
      className={`flex min-h-11 items-center gap-2.5 whitespace-nowrap rounded-lg px-3 text-[15px] no-underline ${
        on ? "bg-[var(--color-primary)] font-semibold text-white" : "text-[#dfe8e2] hover:bg-[#22302a] hover:text-white"
      }`}
    >
      {item.icon}
      {t.admin[item.label]}
    </Link>
  );
}

export function AdminNav() {
  const pathname = usePathname();
  const t = useT();
  const active = (href: string) => (href === "/admin" ? pathname === "/admin" : pathname === href || pathname.startsWith(`${href}/`));
  return (
    <nav aria-label={t.admin.menu} className="flex gap-1 overflow-x-auto md:flex-col md:overflow-visible">
      {ITEMS.map((item) => (
        <NavLink key={item.href} item={item} on={active(item.href)} />
      ))}
      <span className="hidden md:my-2 md:block md:border-t md:border-[#2d3b34]" aria-hidden="true" />
      <NavLink item={BACK} on={false} />
    </nav>
  );
}
