// The banner slip design's layout (lib/pdf/slip.ts draws it, app/(app)/home/BannerPreview shows
// it), in tenths of a millimetre, y DOWN from the slip's top-left. Pure: no I/O, browser-safe.
//
// 6 per page: 88 × 97 mm slips, 3 columns × 2 rows on A4 landscape (the user's sample sheet).
// 4 per page: 97 × 139 mm slips, 2 × 2 on A4 portrait: taller, so a squarer picture fills the
// width too. From the top: the list's picture across the full width (inside the border), a
// thick rule, the centre row, the area + ward row, then the voter's box copied from the list.
//
// The picture keeps its shape: it fills the full width and the banner is as tall as that makes
// it, up to the most that still leaves the voter's box readable. A picture squarer than that
// is centred in the tallest banner with white at its sides. With no picture, the header lines
// stand in a fixed-height text banner.

export type BannerPerPage = 4 | 6;

type Spec = {
  /** the printed sheet (A4) */
  sheet: { w: number; h: number };
  w: number;
  h: number;
  colGap: number;
  rowGap: number;
  cols: number;
  rows: number;
  border: number;
  inset: number;
  /** banner rule under the picture */
  rule: number;
  /** centre / area / ward text size, and its line height */
  info: number;
  infoLh: number;
  /** the ward's upright bar */
  bar: number;
  /** text banner (no picture) */
  textBannerH: number;
  /** the voter's box never gets less than this tall (the box prints larger than in the list) */
  minVoterH: number;
  /** a very wide picture still gets this much banner */
  minBannerH: number;
};

const COMMON = { border: 5, inset: 18, rule: 6, bar: 8, minBannerH: 200 } as const;

export const BANNERS: Record<BannerPerPage, Spec> = {
  6: { ...COMMON, sheet: { w: 2970, h: 2100 }, w: 880, h: 970, colGap: 80, rowGap: 60, cols: 3, rows: 2, info: 36, infoLh: 50, textBannerH: 430, minVoterH: 280 },
  4: { ...COMMON, sheet: { w: 2100, h: 2970 }, w: 970, h: 1390, colGap: 60, rowGap: 60, cols: 2, rows: 2, info: 40, infoLh: 56, textBannerH: 560, minVoterH: 320 },
};

/** The 6-per-page design (the default wherever a page size is not given). */
export const BANNER = BANNERS[6];

export type Box = { x: number; y: number; w: number; h: number };

export type BannerLayout = {
  /** the banner's space */
  banner: Box;
  /** where the picture goes inside it (null: text banner) */
  picture: Box | null;
  rule: Box;
  /** tops of the two text rows */
  row1: number;
  row2: number;
  /** the voter's box: copied in, fitted whole and centred */
  voter: Box;
};

/** The tallest banner that still leaves the voter's box `minVoterH`. */
export function maxBannerH(perPage: BannerPerPage = 6): number {
  const B = BANNERS[perPage];
  return B.h - B.border - B.rule - 8 - 2 * B.infoLh - 10 - B.minVoterH - B.inset;
}

/** Lay out one slip for a picture of `pic` pixels (null: no picture). */
export function bannerLayout(pic: { w: number; h: number } | null, perPage: BannerPerPage = 6): BannerLayout {
  const B = BANNERS[perPage];
  let banner: Box;
  let picture: Box | null = null;
  if (pic && pic.w > 0 && pic.h > 0) {
    const w = B.w - 2 * B.border;
    const full = (w * pic.h) / pic.w;
    const h = Math.max(B.minBannerH, Math.min(maxBannerH(perPage), full));
    banner = { x: B.border, y: B.border, w, h };
    const k = Math.min(w / pic.w, h / pic.h);
    const pw = pic.w * k;
    const ph = pic.h * k;
    picture = { x: banner.x + (w - pw) / 2, y: banner.y + (h - ph) / 2, w: pw, h: ph };
  } else {
    banner = { x: B.inset, y: B.inset, w: B.w - 2 * B.inset, h: B.textBannerH };
  }
  const ruleY = banner.y + banner.h + (picture ? 0 : 10);
  const rule = { x: B.border, y: ruleY, w: B.w - 2 * B.border, h: B.rule };
  const row1 = ruleY + B.rule + 8;
  const row2 = row1 + B.infoLh;
  const top = row2 + B.infoLh + 10;
  const voter = { x: B.inset, y: top, w: B.w - 2 * B.inset, h: B.h - B.inset - top };
  return { banner, picture, rule, row1, row2, voter };
}

/** Top-left corner of slot `slot` on the sheet (slots run down each column, lib/slips/order). */
export function bannerSlotTopLeft(slot: number, perPage: BannerPerPage = 6): { x: number; y: number } {
  const B = BANNERS[perPage];
  const usedW = B.cols * B.w + (B.cols - 1) * B.colGap;
  const usedH = B.rows * B.h + (B.rows - 1) * B.rowGap;
  const mx = (B.sheet.w - usedW) / 2;
  const my = (B.sheet.h - usedH) / 2;
  const col = Math.floor(slot / B.rows);
  const row = slot % B.rows;
  return { x: mx + col * (B.w + B.colGap), y: my + row * (B.h + B.rowGap) };
}
