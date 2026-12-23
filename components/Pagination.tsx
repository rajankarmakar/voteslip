"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { MAX_PAGE_SIZE, PAGE_SIZES, pageCount, pageWindow } from "@/lib/pagination";
import { makeT } from "@/lib/i18n";
import { useLang } from "@/lib/i18n/client";
import { fmtNumber, toAsciiDigits } from "@/lib/text";

/**
 * Pagination bar above a table: count, numbered pages (plain links, so they work
 * without JS), and a "প্রতি পাতায়" selector with 10/20/50/100/custom.
 * Page and size live in the URL (?page=&size=); other query params are kept.
 */
export function Pagination({
  total,
  page,
  size,
  digits,
  label = "items",
}: {
  total: number;
  page: number;
  size: number;
  digits: "bn" | "en";
  /** What is counted: the word after the total. */
  label?: "items" | "lists" | "files" | "users";
}) {
  const t = makeT(useLang().lang, digits); // the bar's own digit style
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const isPreset = (PAGE_SIZES as readonly number[]).includes(size);
  const [custom, setCustom] = useState(!isPreset);
  const [customValue, setCustomValue] = useState(isPreset ? "" : String(size));
  const [customError, setCustomError] = useState(false);

  const pages = pageCount(total, size);
  const n = (v: number) => fmtNumber(v, digits);
  const from = total === 0 ? 0 : (page - 1) * size + 1;
  const to = Math.min(page * size, total);

  const href = (patch: { page?: number; size?: number }) => {
    const q = new URLSearchParams(params);
    const nextPage = patch.page ?? page;
    const nextSize = patch.size ?? size;
    if (nextPage > 1) q.set("page", String(nextPage));
    else q.delete("page");
    q.set("size", String(nextSize));
    return `${pathname}?${q}`;
  };
  // A new size starts again at page 1 (the old page number would point at different rows).
  const setSize = (s: number) => router.replace(href({ size: s, page: 1 }), { scroll: false });

  function applyCustom() {
    const v = Number(toAsciiDigits(customValue.trim()));
    if (!Number.isInteger(v) || v < 1 || v > MAX_PAGE_SIZE) return setCustomError(true);
    setCustomError(false);
    setSize(v);
  }

  if (total === 0) return null;

  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
      <p className="sub text-[14px]" aria-live="polite">
        {t.pager.shown(total, t.pager[label], from, to)}
      </p>

      {pages > 1 && (
        <nav aria-label={t.pager.pages} className="flex flex-wrap items-center gap-1">
          {page > 1 ? (
            <Link className="pg" href={href({ page: page - 1 })} scroll={false} aria-label={t.pager.prevLabel}>
              {t.pager.prev}
            </Link>
          ) : (
            <span className="pg off" aria-hidden>
              {t.pager.prev}
            </span>
          )}
          {pageWindow(page, pages).map((p, i) =>
            p === null ? (
              <span key={`gap-${i}`} className="px-1 text-muted" aria-hidden>
                …
              </span>
            ) : (
              <Link
                key={p}
                className={p === page ? "pg on" : "pg"}
                href={href({ page: p })}
                scroll={false}
                aria-current={p === page ? "page" : undefined}
                aria-label={t.pager.page(p)}
              >
                {n(p)}
              </Link>
            ),
          )}
          {page < pages ? (
            <Link className="pg" href={href({ page: page + 1 })} scroll={false} aria-label={t.pager.nextLabel}>
              {t.pager.next}
            </Link>
          ) : (
            <span className="pg off" aria-hidden>
              {t.pager.next}
            </span>
          )}
        </nav>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2 text-[14px]">
          {t.common.perPage}
          <select
            className="in !mt-0 !w-auto !min-h-9 !py-1"
            value={custom ? "custom" : String(size)}
            onChange={(e) => {
              if (e.target.value === "custom") {
                setCustom(true);
                setCustomValue(String(size));
                return;
              }
              setCustom(false);
              setCustomError(false);
              setSize(Number(e.target.value));
            }}
          >
            {PAGE_SIZES.map((s) => (
              <option key={s} value={s}>
                {n(s)}
              </option>
            ))}
            <option value="custom">{t.pager.custom}</option>
          </select>
        </label>
        {custom && (
          <form
            className="flex items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              applyCustom();
            }}
          >
            <input
              className="in !mt-0 !w-20 !min-h-9 !py-1"
              inputMode="numeric"
              aria-label={t.pager.customLabel(MAX_PAGE_SIZE)}
              aria-invalid={customError || undefined}
              value={customValue}
              onChange={(e) => setCustomValue(e.target.value)}
              maxLength={4}
            />
            <button type="submit" className="btn o !min-h-9 !py-1">
              {t.pager.ok}
            </button>
            {customError && (
              <span role="alert" className="text-[13px] text-red-700">
                {t.pager.customError(MAX_PAGE_SIZE)}
              </span>
            )}
          </form>
        )}
      </div>
    </div>
  );
}
