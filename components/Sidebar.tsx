"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { UserButton } from "@clerk/nextjs";

// Upload, the list of uploaded documents, settings. OCR is opened per document;
// "ব্যবহারকারী" is Clerk's UserButton.
const NAV = [
  { href: "/documents/new", label: "তালিকা আপলোড" },
  { href: "/documents", label: "ডকুমেন্ট" },
  { href: "/settings", label: "সেটিংস" },
] as const;

function isActive(pathname: string, href: string) {
  if (href === "/documents") {
    return pathname === "/documents" || (pathname.startsWith("/documents/") && !pathname.startsWith("/documents/new"));
  }
  return pathname === href || pathname.startsWith(href + "/");
}

export function Sidebar() {
  const pathname = usePathname();
  return (
    <nav className="side" aria-label="প্রধান মেনু">
      <div className="logo">ভোটার স্লিপ</div>
      {NAV.map((item) => {
        const on = isActive(pathname, item.href);
        return (
          <Link key={item.href} href={item.href} className={on ? "nav on" : "nav"} aria-current={on ? "page" : undefined}>
            {item.label}
          </Link>
        );
      })}
      <div className="mt-auto px-3 pt-4">
        <UserButton />
      </div>
    </nav>
  );
}
