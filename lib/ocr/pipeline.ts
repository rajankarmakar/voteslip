// Document scan (spec §10): find every voter box and its position; read each box's printed
// serial only as an order check (lib/ocr/verify). Voter details are never extracted: the slip
// shows the government's box itself (lib/pdf/box-copy), and the recognised text of a box is
// dropped here, right after its serial is read: it never leaves the browser.
// Environment-agnostic: the caller injects how pages are rendered and how a crop is
// recognized, so the same code runs in the browser (pdf.js + tesseract.js workers) and in
// tests (Node canvas + tesseract).

import { cropBox, serialLine } from "./crop";
import { detectGrid } from "./detectGrid";
import type { GrayImage, Rect, RgbaImage } from "./image";
import { parseExpectedCount, parseSerial } from "./parse";

export type OcrEngine = {
  /** Recognize one voter box (single text block). */
  recognize(img: GrayImage): Promise<{ text: string; confidence: number }>;
  /** Recognize a whole page (cover page totals). */
  recognizePage(img: RgbaImage): Promise<{ text: string }>;
};

export type PageSource = {
  numPages: number;
  render(pageNo: number): Promise<RgbaImage>;
};

export type ScannedBox = {
  serialNo: number; // from the box's position: always unique and in sequence
  readSerial: number | null; // what OCR read on the box (the check), null if unreadable
  pageNo: number;
  bbox: Rect; // fractions of the page (0..1)
};

export type PageResult = {
  pageNo: number;
  boxes: number;
  suspicious: string | null;
  voters: ScannedBox[];
};

/** Page coordinates → fractions, rounded to 5 decimals (stable, small JSON). */
function toFractions(r: Rect, w: number, h: number): Rect {
  const f = (v: number) => Math.round(v * 1e5) / 1e5;
  return { x: f(r.x / w), y: f(r.y / h), w: f(r.w / w), h: f(r.h / h) };
}

function isBlank(img: RgbaImage): boolean {
  // fewer than 0.2% dark pixels (sampled)
  let dark = 0;
  let n = 0;
  for (let i = 0; i < img.data.length; i += 4 * 7) {
    n++;
    if (img.data[i] < 128) dark++;
  }
  return dark / n < 0.002;
}

export type RunOptions = {
  source: PageSource;
  engine: OcrEngine;
  /** Pages already saved (resume): skipped. */
  skipPages?: Set<number>;
  /** Last serial already saved (resume). */
  lastSerial?: number;
  /** Called after each page; the browser saves the page here. */
  onPage?: (page: PageResult) => Promise<void> | void;
  onProgress?: (p: { pageNo: number; numPages: number; step: "render" | "detect" | "ocr"; done?: number; total?: number }) => void;
  shouldStop?: () => boolean;
};

export type RunSummary = { expectedCount: number | null; found: number; misread: number; suspiciousPages: number[] };

export async function runScan(o: RunOptions): Promise<RunSummary> {
  let serial = o.lastSerial ?? 0;
  let expectedCount: number | null = null;
  let found = o.lastSerial ?? 0;
  let misread = 0;
  const suspiciousPages: number[] = [];

  const todo: number[] = [];
  for (let p = 1; p <= o.source.numPages; p++) if (!o.skipPages?.has(p)) todo.push(p);

  // The next page renders while this one is read.
  let next = todo.length ? o.source.render(todo[0]) : null;
  for (let k = 0; k < todo.length; k++) {
    if (o.shouldStop?.()) break;
    const pageNo = todo[k];

    o.onProgress?.({ pageNo, numPages: o.source.numPages, step: "render" });
    const img = await next!;
    next = k + 1 < todo.length ? o.source.render(todo[k + 1]) : null;
    next?.catch(() => {}); // awaited next round; when the loop ends first, its error is moot
    o.onProgress?.({ pageNo, numPages: o.source.numPages, step: "detect" });
    const grid = detectGrid(img);

    // Cover page (no boxes, not blank, before any voter page): read the expected total.
    if (grid.boxes.length === 0) {
      if (expectedCount == null && serial === 0 && !isBlank(img)) {
        expectedCount = parseExpectedCount((await o.engine.recognizePage(img)).text);
      }
      await o.onPage?.({ pageNo, boxes: 0, suspicious: null, voters: [] });
      continue;
    }
    if (grid.suspicious) suspiciousPages.push(pageNo);

    let done = 0;
    const total = grid.boxes.length;
    o.onProgress?.({ pageNo, numPages: o.source.numPages, step: "ocr", done, total });
    // Only the serial survives; the text is dropped as soon as it is read. The box's first
    // line is read first; when it does not give the serial the box's position expects, the
    // whole box is read, so the check is as strict as reading every whole box.
    const base = serial;
    const serials = await Promise.all(
      grid.boxes.map(async (box, i) => {
        const crop = cropBox(img, box);
        const line = serialLine(crop);
        let n = line ? parseSerial((await o.engine.recognize(line)).text) : null;
        if (n !== base + i + 1) n = parseSerial((await o.engine.recognize(crop)).text);
        o.onProgress?.({ pageNo, numPages: o.source.numPages, step: "ocr", done: ++done, total });
        return n;
      }),
    );

    const voters: ScannedBox[] = grid.boxes.map((box, i) => {
      serial += 1;
      if (serials[i] !== serial) misread++;
      return { serialNo: serial, readSerial: serials[i], pageNo, bbox: toFractions(box, img.width, img.height) };
    });

    found += voters.length;
    await o.onPage?.({ pageNo, boxes: grid.boxes.length, suspicious: grid.suspicious, voters });
  }

  return { expectedCount, found, misread, suspiciousPages };
}
