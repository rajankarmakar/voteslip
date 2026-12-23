// Where the classic slips (lib/pdf/slip.ts, frameOperators) sit on the sheet. Pure: browser-safe,
// so the form can show the arrangement and slip size too.
//
// Landscape (the approved Sheet board): 2 columns, cells 408 px wide with 12 px gaps on an
// 860 px page; 3 rows at 6 per page, 2 at 4. The classic slip is a wide card, so portrait puts
// the slips in ONE column, as large as the page's height allows, centred.

import { slotPosition, type SlipsPerPage } from "@/lib/slips/order";
import { a4, type Orientation } from "@/lib/slips/sheet";

/** The slip's design width and heights (CSS px). */
export const SLIP_W = 1120;
export const CARD_H = { 6: 500, 4: 772 } as const;

const LANDSCAPE_PX = a4("landscape").w / 860;
const CELL_W = 408 * LANDSCAPE_PX;
/** The gap between slips, in points (both orientations). */
const CELL_GAP = 12 * LANDSCAPE_PX;
/** Portrait: the page's top/bottom margin, in points (5 mm). */
const PORTRAIT_MARGIN = 14.17;

/** Points per design px on paper (landscape: a 6-per slip ≈ 141 × 63 mm). */
export const SLIP_SCALE = CELL_W / SLIP_W;

export type ClassicSheet = {
  page: { w: number; h: number };
  cols: number;
  rows: number;
  /** points per design px */
  scale: number;
  /** one slip, in points */
  slip: { w: number; h: number };
};

export function classicSheet(perPage: SlipsPerPage, orientation: Orientation = "landscape"): ClassicSheet {
  const page = a4(orientation);
  const h = CARD_H[perPage];
  if (orientation === "landscape") {
    return { page, cols: 2, rows: perPage / 2, scale: SLIP_SCALE, slip: { w: SLIP_W * SLIP_SCALE, h: h * SLIP_SCALE } };
  }
  const rows = perPage;
  const scale = Math.min((page.h - 2 * PORTRAIT_MARGIN - (rows - 1) * CELL_GAP) / (rows * h), (page.w - 2 * PORTRAIT_MARGIN) / SLIP_W);
  return { page, cols: 1, rows, scale, slip: { w: SLIP_W * scale, h: h * scale } };
}

/** Lower-left corner (points, y up) of slot `slot`; slots run down each column (lib/slips/order). */
export function classicCellOrigin(perPage: SlipsPerPage, slot: number, orientation: Orientation = "landscape") {
  const s = classicSheet(perPage, orientation);
  const usedW = s.cols * s.slip.w + (s.cols - 1) * CELL_GAP;
  const usedH = s.rows * s.slip.h + (s.rows - 1) * CELL_GAP;
  const mx = (s.page.w - usedW) / 2;
  const my = (s.page.h - usedH) / 2;
  const { col, row } = slotPosition(perPage, slot, s.rows);
  return {
    x: mx + col * (s.slip.w + CELL_GAP),
    y: s.page.h - my - (row + 1) * s.slip.h - row * CELL_GAP,
    scale: s.scale,
  };
}
