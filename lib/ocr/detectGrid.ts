// Pure-JS detection of the ruled voter boxes on a rendered page (spec §10 steps 2-4).
//
// Voter pages are a grid of SEPARATE ruled rectangles (3 columns, 5 or 6 rows,
// white gaps between boxes) below a header. Approach:
//   1. binarize (Otsu, capped so the light diagonal watermark stays white)
//   2. horizontal ruling lines = rows whose LONG continuous dark runs (each >= 10% of the
//      width) add up to >= 22% of the width (one box). Bangla text has a continuous headline
//      (মাত্রা) that makes text rows dark too, but it breaks at every word gap.
//   3. for each band between two horizontal lines, vertical lines = columns that are
//      dark for >= 85% of the band height
//   4. boxes = vertical-line pairs whose width is a plausible voter-box width
// Cover pages, blank pages and the full-width header block produce no boxes.

import { otsu, toGray, type GrayImage, type Rect, type RgbaImage } from "./image";

export type GridResult = {
  boxes: Rect[]; // reading order: row by row, left to right
  rows: number;
  cols: number;
  /** Something looks off: caller should flag the page for manual fixing. */
  suspicious: string | null;
};

export type GridOptions = {
  /** Darkest gray value treated as ink is min(otsu, maxThreshold). */
  maxThreshold?: number;
  minHLineCoverage?: number;
  /** A run must be at least this fraction of the width to count toward a horizontal line. */
  minHRun?: number;
  minVLineCoverage?: number;
  /** Box width as a fraction of page width. */
  minBoxWidth?: number;
  maxBoxWidth?: number;
  /** Box height as a fraction of page height. */
  minBoxHeight?: number;
  expectedCols?: number;
};

const DEFAULTS: Required<GridOptions> = {
  maxThreshold: 160,
  minHLineCoverage: 0.22, // one box width is ~28%: a last row with a single box still counts
  minHRun: 0.1,
  minVLineCoverage: 0.85,
  minBoxWidth: 0.2,
  maxBoxWidth: 0.45,
  minBoxHeight: 0.06,
  expectedCols: 3,
};

/** Group consecutive indices into [start, end] runs and return their centres. */
function clusterLines(flags: boolean[], maxGap = 2): { start: number; end: number }[] {
  const out: { start: number; end: number }[] = [];
  let start = -1;
  let last = -1;
  for (let i = 0; i < flags.length; i++) {
    if (!flags[i]) continue;
    if (start >= 0 && i - last <= maxGap) {
      last = i;
    } else {
      if (start >= 0) out.push({ start, end: last });
      start = last = i;
    }
  }
  if (start >= 0) out.push({ start, end: last });
  return out;
}

export function binarize(gray: GrayImage, maxThreshold: number): Uint8Array {
  const t = Math.min(otsu(gray), maxThreshold);
  const ink = new Uint8Array(gray.data.length);
  for (let i = 0; i < ink.length; i++) ink[i] = gray.data[i] <= t ? 1 : 0;
  return ink;
}

export function detectGrid(img: RgbaImage, options: GridOptions = {}): GridResult {
  const o = { ...DEFAULTS, ...options };
  const { width: W, height: H } = img;
  const ink = binarize(toGray(img), o.maxThreshold);

  // 1. horizontal lines: sum of long runs per row (gaps of <= 2 px are bridged)
  const minRun = W * o.minHRun;
  const rowLong = new Uint32Array(H);
  for (let y = 0; y < H; y++) {
    const off = y * W;
    let total = 0;
    let run = 0;
    let gap = 0;
    for (let x = 0; x < W; x++) {
      if (ink[off + x]) {
        run += gap + 1;
        gap = 0;
      } else if (run > 0 && gap < 2) {
        gap++;
      } else {
        if (run >= minRun) total += run;
        run = 0;
        gap = 0;
      }
    }
    if (run >= minRun) total += run;
    rowLong[y] = total;
  }
  const hLines = clusterLines(Array.from(rowLong, (n) => n >= W * o.minHLineCoverage));

  // 2. bands between consecutive horizontal lines -> vertical lines -> boxes
  const boxRows: Rect[][] = [];
  for (let i = 0; i + 1 < hLines.length; i++) {
    const top = hLines[i].end + 1;
    const bottom = hLines[i + 1].start - 1;
    const bandH = bottom - top + 1;
    if (bandH < H * o.minBoxHeight) continue; // gap between box rows, or a thin header strip

    const colDark = new Uint32Array(W);
    for (let y = top; y <= bottom; y++) {
      const off = y * W;
      for (let x = 0; x < W; x++) colDark[x] += ink[off + x];
    }
    const vLines = clusterLines(Array.from(colDark, (n) => n >= bandH * o.minVLineCoverage));

    const row: Rect[] = [];
    for (let j = 0; j + 1 < vLines.length; j++) {
      const left = vLines[j].start;
      const right = vLines[j + 1].end;
      const w = right - left + 1;
      if (w < W * o.minBoxWidth || w > W * o.maxBoxWidth) continue; // gap between boxes, or header
      row.push({ x: left, y: hLines[i].start, w, h: hLines[i + 1].end - hLines[i].start + 1 });
    }
    if (row.length) boxRows.push(row);
  }

  const boxes = boxRows.flat();
  const cols = Math.max(0, ...boxRows.map((r) => r.length));
  let suspicious: string | null = null;

  if (boxes.length > 0) {
    // every row except the last must be full; the last row may be partial, even when it is the
    // page's only row (a list's last page can hold just 1 or 2 boxes). A missing box is still
    // caught by the cover-page total and the serial order (verify.ts).
    const ragged = boxRows.slice(0, -1).some((r) => r.length !== o.expectedCols);
    if (ragged || cols > o.expectedCols) suspicious = `unexpected column count`;

    // Box widths within 15% of the median (spec §10 step 4). Heights legitimately differ
    // between rows (a wrapped address makes a row taller), so they are checked separately.
    const median = (xs: number[]) => xs.slice().sort((a, b) => a - b)[Math.floor(xs.length / 2)];
    const mw = median(boxes.map((b) => b.w));
    if (boxes.some((b) => Math.abs(b.w - mw) > mw * 0.15)) suspicious = suspicious ?? "box widths vary more than 15%";
    // Columns line up across rows.
    for (let c = 0; c < cols; c++) {
      const xs = boxRows.map((r) => r[c]?.x).filter((x): x is number => x != null);
      if (Math.max(...xs) - Math.min(...xs) > W * 0.02) suspicious = suspicious ?? "columns not aligned";
    }
    // A row much shorter than the others usually means a ruling line was missed or invented.
    const rowHeights = boxRows.map((r) => r[0].h);
    const mh = median(rowHeights);
    if (rowHeights.some((h) => h < mh * 0.6 || h > mh * 1.8)) suspicious = suspicious ?? "row heights inconsistent";
  }

  return { boxes, rows: boxRows.length, cols, suspicious };
}
