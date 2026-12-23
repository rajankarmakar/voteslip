"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { useT } from "@/lib/i18n/client";
import type { Dict } from "@/lib/i18n";

// The admin sidebar's links. Users, prices and the activity log join as their pages land.

const svg = { width: 20, height: 20, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;

type Item = { href: string; label: keyof Dict["admin"]; icon: ReactNode };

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
