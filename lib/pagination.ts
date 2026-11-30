// Table pagination from the URL (?page=&size=). Pure: shared by server pages and client UI.
import { toAsciiDigits } from "@/lib/text";

export const PAGE_SIZES = [10, 20, 50, 100] as const;
export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 500; // custom sizes are capped so one request stays cheap
const MAX_PAGE = 100_000;

export type Paging = { page: number; size: number };

function int(v: unknown, min: number, max: number): number | null {
  const s = Array.isArray(v) ? v[0] : v;
  if (typeof s !== "string" || !/^[0-9০-৯]{1,7}$/.test(s.trim())) return null;
  const n = Number(toAsciiDigits(s.trim()));
  return n >= min && n <= max ? n : null;
}

/** Bad or missing values fall back to page 1 / the table's default size (never an error). */
export function parsePaging(params: Record<string, unknown>, defaultSize = DEFAULT_PAGE_SIZE): Paging {
  return {
    page: int(params.page, 1, MAX_PAGE) ?? 1,
    size: int(params.size, 1, MAX_PAGE_SIZE) ?? defaultSize,
  };
}

export function pageCount(total: number, size: number): number {
  return Math.max(1, Math.ceil(total / size));
}

/** A page past the end (rows deleted, size changed) shows the last page instead of nothing. */
export function clampPage(p: Paging, total: number): Paging {
  return { size: p.size, page: Math.min(p.page, pageCount(total, p.size)) };
}

export function offsetOf(p: Paging): number {
  return (p.page - 1) * p.size;
}

/**
 * Page numbers to show: first, last, and `radius` around the current page. Gaps are null
 * ("…"), except a gap of exactly one page, which shows that page instead.
 */
export function pageWindow(page: number, pages: number, radius = 2): (number | null)[] {
  const keep = new Set([1, pages]);
  for (let i = page - radius; i <= page + radius; i++) if (i >= 1 && i <= pages) keep.add(i);
  const sorted = [...keep].sort((a, b) => a - b);
  const out: (number | null)[] = [];
  sorted.forEach((n, i) => {
    const gap = i > 0 ? n - sorted[i - 1] : 1;
    if (gap === 2) out.push(n - 1);
    else if (gap > 2) out.push(null);
    out.push(n);
  });
  return out;
}
