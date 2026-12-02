"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useT } from "@/lib/i18n/client";
import { fmtDigits } from "@/lib/text";
import type { MediaSort } from "@/lib/validation/media";
import { setMediaView, useMediaView } from "./view";

const SEARCH_DELAY_MS = 350;

const SORTS = ["new", "old", "name", "size", "used"] as const satisfies readonly MediaSort[];
const SORT_KEY = { new: "sortNew", old: "sortOld", name: "sortName", size: "sortSize", used: "sortUsed" } as const;

/**
 * Search, order, and how files are shown. Search and order live in the URL (a new one starts
 * again at page 1); grid/list and the column count are remembered in this browser.
 */
export function MediaToolbar({ digits }: { digits: "bn" | "en" }) {
  const router = useRouter();
  const t = useT();
  const pathname = usePathname();
  const params = useSearchParams();
  const view = useMediaView();
  const [q, setQ] = useState(params.get("q") ?? "");
  const typed = useRef(false);

  function go(patch: Record<string, string>) {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    next.delete("page");
    const s = next.toString();
    router.replace(s ? `${pathname}?${s}` : pathname, { scroll: false });
  }

  useEffect(() => {
    if (!typed.current) return;
    const t = setTimeout(() => go({ q: q.trim() }), SEARCH_DELAY_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the typed text starts a search
  }, [q]);

  return (
    <div className="flex flex-wrap items-center gap-2.5">
      <label className="relative block flex-[1_1_260px]">
        <span className="sr-only">{t.media.searchLabel}</span>
        <svg className="absolute left-3 top-[13px]" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#52625a" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <circle cx="11" cy="11" r="7" />
          <path d="M20 20l-4-4" />
        </svg>
        <input
          className="in !mt-0 pl-[38px]"
          type="search"
          placeholder={t.media.searchPlaceholder}
          value={q}
          maxLength={80}
          onChange={(e) => {
            typed.current = true;
            setQ(e.target.value);
          }}
        />
      </label>
      <label className="flex items-center gap-2 text-[14px] text-[var(--color-muted)]">
        {t.media.sort}
        <select className="in !mt-0 !w-auto min-w-[170px]" value={params.get("sort") ?? "new"} onChange={(e) => go({ sort: e.target.value === "new" ? "" : e.target.value })}>
          {SORTS.map((v) => (
            <option key={v} value={v}>
              {t.media[SORT_KEY[v]]}
            </option>
          ))}
        </select>
      </label>
      <div className="seg" role="group" aria-label={t.media.view}>
        <button type="button" aria-pressed={view.mode === "grid"} onClick={() => setMediaView({ mode: "grid" })}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <rect x="3" y="3" width="7" height="7" rx="1" />
            <rect x="14" y="3" width="7" height="7" rx="1" />
            <rect x="3" y="14" width="7" height="7" rx="1" />
            <rect x="14" y="14" width="7" height="7" rx="1" />
          </svg>
          {t.media.grid}
        </button>
        <button type="button" aria-pressed={view.mode === "list"} onClick={() => setMediaView({ mode: "list" })}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />
          </svg>
          {t.media.lines}
        </button>
      </div>
      {view.mode === "grid" && (
        // Phones always get 2 or 1 columns, so the choice is only offered on wider screens.
        <div className="seg max-[760px]:!hidden" role="group" aria-label={t.media.columns}>
          {([2, 3, 4] as const).map((c) => (
            <button key={c} type="button" aria-pressed={view.cols === c} aria-label={t.media.nColumns(c)} onClick={() => setMediaView({ cols: c })}>
              {fmtDigits(c, digits)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
