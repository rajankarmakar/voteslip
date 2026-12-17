"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useT } from "@/lib/i18n/client";
import { fmtDigits } from "@/lib/text";

const SEARCH_DELAY_MS = 350;

/**
 * Search and the four dropdown filters of the generated-PDF list. Everything lives in the URL,
 * so a filtered view can be reloaded or shared; any change starts again at page 1.
 */
export function ListToolbar({ wards, digits }: { wards: number[]; digits: "bn" | "en" }) {
  const router = useRouter();
  const t = useT();
  const pathname = usePathname();
  const params = useSearchParams();
  const [q, setQ] = useState(params.get("q") ?? "");
  const typed = useRef(false);
  // The address last asked for, until the router shows it: a second quick change builds on the
  // first instead of undoing it (params and the address bar lag behind router.replace).
  const pending = useRef<string | null>(null);
  const shown = params.toString();
  useEffect(() => {
    if (pending.current === shown) pending.current = null;
  }, [shown]);

  function go(patch: Record<string, string>) {
    const next = new URLSearchParams(pending.current ?? shown);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    next.delete("page");
    const s = next.toString();
    pending.current = s;
    // never outlive a navigation that ends elsewhere (a chip or the back button)
    setTimeout(() => pending.current === s && (pending.current = null), 3000);
    router.replace(s ? `${pathname}?${s}` : pathname, { scroll: false });
  }

  // Search as the user types, after a short pause.
  useEffect(() => {
    if (!typed.current) return;
    const t = setTimeout(() => go({ q: q.trim() }), SEARCH_DELAY_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the typed text starts a search
  }, [q]);

  const select = (name: string, label: string, options: [string, string][], minW: string) => (
    <label className="flex items-center gap-2 text-[14px] text-[var(--color-muted)]">
      {label}
      <select className={`in !mt-0 !w-auto ${minW}`} value={params.get(name) ?? ""} onChange={(e) => go({ [name]: e.target.value })}>
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <div className="flex flex-wrap items-center gap-2.5">
      <label className="relative block flex-[1_1_280px]">
        <span className="sr-only">{t.common.search}</span>
        <svg
          className="absolute left-3 top-[13px]"
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="#52625a"
          strokeWidth="2"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <circle cx="11" cy="11" r="7" />
          <path d="M20 20l-4-4" />
        </svg>
        <input
          className="in !mt-0 pl-[38px]"
          type="search"
          placeholder={t.generated.searchPlaceholder}
          value={q}
          maxLength={80}
          onChange={(e) => {
            typed.current = true;
            setQ(e.target.value);
          }}
        />
      </label>
      {select("gender", t.common.list, [["", t.common.all], ["male", t.common.male], ["female", t.common.female]], "min-w-[120px]")}
      {select("design", t.common.design, [["", t.common.all], ["classic", t.common.designName("classic")], ["banner", t.common.designName("banner")]], "min-w-[140px]")}
      {select(
        "ward",
        t.common.ward,
        [["", t.common.all], ...wards.map((w): [string, string] => [String(w), fmtDigits(String(w).padStart(2, "0"), digits)])],
        "min-w-[110px]",
      )}
      {select("since", t.generated.time, [["", t.generated.anyTime], ["today", t.generated.today], ["7d", t.generated.last7], ["30d", t.generated.last30]], "min-w-[150px]")}
    </div>
  );
}
