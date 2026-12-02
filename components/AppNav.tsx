"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { useT } from "@/lib/i18n/client";
import type { Dict } from "@/lib/i18n";

// Sidebar menu (approved design: artifact 3Dcy6v6yeqGXJzkKeNAMaJ).

type Item = { href: string; label: keyof Dict["nav"]; icon: ReactNode };

const svg = { width: 20, height: 20, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;

const MAIN: Item[] = [
  {
    href: "/",
    label: "dashboard",
    icon: (
      <svg {...svg}>
        <rect x="3" y="3" width="7" height="9" rx="1.5" />
        <rect x="14" y="3" width="7" height="5" rx="1.5" />
        <rect x="14" y="12" width="7" height="9" rx="1.5" />
        <rect x="3" y="16" width="7" height="5" rx="1.5" />
      </svg>
    ),
  },
  {
    href: "/media",
    label: "media",
    icon: (
      <svg {...svg}>
        <rect x="3" y="4" width="18" height="16" rx="2" />
        <circle cx="9" cy="10" r="2" />
        <path d="M21 16l-5-5-9 9" />
      </svg>
    ),
  },
  {
    href: "/generated",
    label: "generated",
    icon: (
      <svg {...svg}>
        <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" />
        <path d="M14 3v6h6" />
        <path d="M9 15l2 2 4-4" />
      </svg>
    ),
  },
];

const SETTINGS: Item = {
  href: "/settings",
  label: "settings",
  icon: (
    <svg {...svg}>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1" />
    </svg>
  ),
};

function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

function NavLink({ item, pathname }: { item: Item; pathname: string }) {
  const t = useT();
  const on = isActive(pathname, item.href);
  return (
    <Link
      href={item.href}
      aria-current={on ? "page" : undefined}
      className={`flex min-h-11 items-center gap-3 whitespace-nowrap rounded-[10px] px-3.5 no-underline ${
        on ? "bg-[var(--color-primary-tint)] font-semibold text-[#0b5a41]" : "font-medium text-[#3b4a42] hover:bg-[#eef3ef] hover:text-[var(--color-ink)]"
      }`}
    >
      {item.icon}
      {t.nav[item.label]}
    </Link>
  );
}

/** The menu links: a column in the sidebar, a scrolling row on a phone. */
export function AppNav({ account }: { account: ReactNode }) {
  const pathname = usePathname();
  const t = useT();
  return (
    <>
      <nav aria-label={t.common.mainMenu} className="flex gap-1 overflow-x-auto md:flex-col md:overflow-visible">
        {MAIN.map((item) => (
          <NavLink key={item.href} item={item} pathname={pathname} />
        ))}
      </nav>
      <div className="flex items-center gap-1 md:mt-auto md:flex-col md:items-stretch md:border-t md:border-[#e6ebe7] md:pt-3.5">
        <NavLink item={SETTINGS} pathname={pathname} />
        <div className="flex min-h-11 items-center px-3.5">{account}</div>
      </div>
    </>
  );
}
