// The banner slip design's layout (lib/pdf/slip.ts draws it, app/(app)/home/BannerPreview shows
// it), in tenths of a millimetre, y DOWN from the slip's top-left. Pure: no I/O, browser-safe.
//
// Four sheets, A4 either way up (lib/slips/sheet):
//   6 per page, landscape: 88 × 97 mm slips, 3 columns × 2 rows (the user's sample sheet).
//   6 per page, portrait:  97 × 90 mm slips, 2 × 3.
//   4 per page, portrait:  97 × 139 mm slips, 2 × 2: taller, so a squarer picture fills the width.
//   4 per page, landscape: 139 × 97 mm slips, 2 × 2: wide, so a wide picture fills it.
// From the top: the list's picture across the full width (inside the border), a thick rule,
// the centre row, the area + ward row, then the voter's box copied from the list.
//
// The picture keeps its shape: it fills the full width and the banner is as tall as that makes
// it, up to the most that still leaves the voter's box readable. A picture squarer than that
// is centred in the tallest banner with white at its sides. With no picture, the header lines
// stand in a fixed-height text banner. bestPicture() gives the shape that fills it exactly.

import { legacyOrientation, type Orientation } from "@/lib/slips/sheet";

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
const LANDSCAPE = { w: 2970, h: 2100 } as const;
const PORTRAIT = { w: 2100, h: 2970 } as const;

export const BANNERS: Record<BannerPerPage, Record<Orientation, Spec>> = {
  6: {
    landscape: { ...COMMON, sheet: LANDSCAPE, w: 880, h: 970, colGap: 80, rowGap: 60, cols: 3, rows: 2, info: 36, infoLh: 50, textBannerH: 430, minVoterH: 280 },
    portrait: { ...COMMON, sheet: PORTRAIT, w: 970, h: 900, colGap: 60, rowGap: 60, cols: 2, rows: 3, info: 36, infoLh: 50, textBannerH: 430, minVoterH: 280 },
  },
  4: {
    portrait: { ...COMMON, sheet: PORTRAIT, w: 970, h: 1390, colGap: 60, rowGap: 60, cols: 2, rows: 2, info: 40, infoLh: 56, textBannerH: 560, minVoterH: 320 },
    // a wide slip: the voter's box gets more height, so it is not lost in the width
    landscape: { ...COMMON, sheet: LANDSCAPE, w: 1390, h: 970, colGap: 60, rowGap: 60, cols: 2, rows: 2, info: 40, infoLh: 56, textBannerH: 420, minVoterH: 360 },
  },
};

/** One sheet's spec; the orientation defaults to the one the design always had at that size. */
export function bannerSpec(perPage: BannerPerPage = 6, orientation: Orientation = legacyOrientation("banner", perPage)): Spec {
  return BANNERS[perPage][orientation];
}

/** The 6-per-page landscape design (the default wherever a page is not given). */
export const BANNER = BANNERS[6].landscape;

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
export function maxBannerH(perPage: BannerPerPage = 6, orientation?: Orientation): number {
  const B = bannerSpec(perPage, orientation);
  return B.h - B.border - B.rule - 8 - 2 * B.infoLh - 10 - B.minVoterH - B.inset;
}

/** Lay out one slip for a picture of `pic` pixels (null: no picture). */
export function bannerLayout(pic: { w: number; h: number } | null, perPage: BannerPerPage = 6, orientation?: Orientation): BannerLayout {
  const B = bannerSpec(perPage, orientation);
  let banner: Box;
  let picture: Box | null = null;
  if (pic && pic.w > 0 && pic.h > 0) {
    const w = B.w - 2 * B.border;
    const full = (w * pic.h) / pic.w;
    const h = Math.max(B.minBannerH, Math.min(maxBannerH(perPage, orientation), full));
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
export function bannerSlotTopLeft(slot: number, perPage: BannerPerPage = 6, orientation?: Orientation): { x: number; y: number } {
  const B = bannerSpec(perPage, orientation);
  const usedW = B.cols * B.w + (B.cols - 1) * B.colGap;
  const usedH = B.rows * B.h + (B.rows - 1) * B.rowGap;
  const mx = (B.sheet.w - usedW) / 2;
  const my = (B.sheet.h - usedH) / 2;
  const col = Math.floor(slot / B.rows);
  const row = slot % B.rows;
  return { x: mx + col * (B.w + B.colGap), y: my + row * (B.h + B.rowGap) };
}

/**
 * The picture that fills a slip's banner exactly: full width, as tall as the banner may be.
 * `ratio` is width ÷ height; `px` the size to make it, at most the 1600 px a poster is stored at
 * (lib/reencode POSTER_MAX_SIDE), which prints at about 290 dpi on the widest banner.
 * A wider picture still fills the width (with a shorter banner); a squarer one gets white sides.
 */
export function bestPicture(perPage: BannerPerPage, orientation: Orientation): { ratio: number; px: { w: number; h: number } } {
  const B = bannerSpec(perPage, orientation);
  const w = B.w - 2 * B.border;
  const ratio = w / maxBannerH(perPage, orientation);
  const long = 1600;
  const px = ratio >= 1 ? { w: long, h: Math.round(long / ratio / 10) * 10 } : { w: Math.round((long * ratio) / 10) * 10, h: long };
  return { ratio, px };
}
