"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { UserButton } from "@clerk/nextjs";

// Order follows the design sidebar. "ক্রপ ও OCR" / "OCR যাচাই" are per-document
// (opened from ডকুমেন্ট); "ব্যবহারকারী" is replaced by Clerk's UserButton.
const NAV = [
  { href: "/dashboard", label: "ড্যাশবোর্ড" },
  { href: "/documents/new", label: "তালিকা আপলোড" },
  { href: "/documents", label: "ডকুমেন্ট" },
  { href: "/candidates", label: "প্রার্থী সেটআপ" },
  { href: "/formats", label: "ফরম্যাট সেটআপ" },
  { href: "/designs", label: "স্লিপ ডিজাইন" },
  { href: "/export", label: "পিডিএফ তৈরি" },
  { href: "/press", label: "প্রেস রিপোর্ট" },
  { href: "/company", label: "কোম্পানি সেটআপ" },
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
