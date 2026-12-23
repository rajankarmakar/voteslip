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
      {/* gear */}
      <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  ),
};

// Shown only to the super admin (the layout asks is_super_admin()); /admin 404s for anyone else.
const ADMIN: Item = {
  href: "/admin",
  label: "admin",
  icon: (
    <svg {...svg}>
      <path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z" />
      <path d="M9 12l2 2 4-4" />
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
export function AppNav({ account, isAdmin = false, plan }: { account: ReactNode; isAdmin?: boolean; plan?: ReactNode }) {
  const pathname = usePathname();
  const t = useT();
  return (
    <>
      <nav aria-label={t.common.mainMenu} className="flex gap-1 overflow-x-auto md:flex-col md:overflow-visible">
        {MAIN.map((item) => (
          <NavLink key={item.href} item={item} pathname={pathname} />
        ))}
      </nav>
      {plan && <div className="hidden md:mt-auto md:block">{plan}</div>}
      <div className={`flex items-center gap-1 md:flex-col md:items-stretch md:border-t md:border-[#e6ebe7] md:pt-3.5 ${plan ? "" : "md:mt-auto"}`}>
        {isAdmin && <NavLink item={ADMIN} pathname={pathname} />}
        <NavLink item={SETTINGS} pathname={pathname} />
        <div className="flex min-h-11 items-center px-3.5">{account}</div>
      </div>
    </>
  );
}
