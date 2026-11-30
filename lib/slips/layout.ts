// Slip page layouts (spec §11). Sizes in mm for A4 portrait with 8 mm margins.
// Spec §17 Q6: 4-per-page and 6-per-page at launch; others come later.

export const SLIP_LAYOUTS = ["four_per_page", "six_per_page"] as const;
export type SlipLayout = (typeof SLIP_LAYOUTS)[number];

export const PAGE_MM = { w: 210, h: 297, margin: 8 } as const;

export const LAYOUT_SPEC: Record<SlipLayout, { label: string; cols: number; rows: number; compact: boolean }> = {
  four_per_page: { label: "৪ ভোটার / পাতা", cols: 2, rows: 2, compact: false },
  six_per_page: { label: "৬ ভোটার / পাতা", cols: 2, rows: 3, compact: true },
};

export function perPage(layout: SlipLayout): number {
  const s = LAYOUT_SPEC[layout];
  return s.cols * s.rows;
}

export function isSlipLayout(v: unknown): v is SlipLayout {
  return typeof v === "string" && (SLIP_LAYOUTS as readonly string[]).includes(v);
}

/** Split items into pages of `perPage(layout)`. */
export function paginate<T>(items: T[], layout: SlipLayout): T[][] {
  const n = perPage(layout);
  const pages: T[][] = [];
  for (let i = 0; i < items.length; i += n) pages.push(items.slice(i, i + n));
  return pages;
}
