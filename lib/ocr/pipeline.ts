// Document OCR pipeline (spec §10). Environment-agnostic: the caller injects how
// pages are rendered and how a crop is recognized, so the same code runs in the
// browser (pdf.js + tesseract.js workers) and in tests (Node canvas + tesseract).

import { cropBox } from "./crop";
import { detectGrid } from "./detectGrid";
import type { GrayImage, Rect, RgbaImage } from "./image";
import { parseExpectedCount, parseVoterBox, type ParsedVoter } from "./parse";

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

export type OcrVoter = Omit<ParsedVoter, "serialNo" | "issues"> & {
  serialNo: number; // assigned: always unique and in sequence
  pageNo: number;
  bbox: Rect; // fractions of the page (0..1)
  ocrConfidence: number;
  issues: string[];
  needsReview: boolean;
};

export type PageResult = {
  pageNo: number;
  boxes: number;
  suspicious: string | null;
  voters: OcrVoter[];
};

export const LOW_CONFIDENCE = 60;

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
  voterNoLengths?: number[];
  /** Called after each page; the browser saves the page here. */
  onPage?: (page: PageResult) => Promise<void> | void;
  onProgress?: (p: { pageNo: number; numPages: number; step: "render" | "detect" | "ocr"; done?: number; total?: number }) => void;
  shouldStop?: () => boolean;
};

export type RunSummary = { expectedCount: number | null; found: number; flagged: number; suspiciousPages: number[] };

export async function runOcr(o: RunOptions): Promise<RunSummary> {
  let serial = o.lastSerial ?? 0;
  let expectedCount: number | null = null;
  let found = o.lastSerial ?? 0;
  let flagged = 0;
  const suspiciousPages: number[] = [];

  for (let pageNo = 1; pageNo <= o.source.numPages; pageNo++) {
    if (o.shouldStop?.()) break;
    if (o.skipPages?.has(pageNo)) continue;

    o.onProgress?.({ pageNo, numPages: o.source.numPages, step: "render" });
    const img = await o.source.render(pageNo);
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
    const recognized = await Promise.all(
      grid.boxes.map(async (box) => {
        const r = await o.engine.recognize(cropBox(img, box));
        o.onProgress?.({ pageNo, numPages: o.source.numPages, step: "ocr", done: ++done, total });
        return { box, ...r };
      }),
    );

    const voters: OcrVoter[] = recognized.map(({ box, text, confidence }) => {
      const p = parseVoterBox(text, { voterNoLengths: o.voterNoLengths });
      const expected = serial + 1;
      const issues = p.issues.filter((i) => i !== "serial");
      if (p.serialNo !== expected) issues.push(p.serialNo == null ? "serial" : "sequence");
      if (confidence < LOW_CONFIDENCE) issues.push("low_confidence");
      if (grid.suspicious) issues.push("page_layout");
      serial = expected;
      return {
        ...p,
        serialNo: expected,
        pageNo,
        bbox: toFractions(box, img.width, img.height),
        ocrConfidence: Math.round(confidence * 10) / 10,
        issues,
        needsReview: issues.length > 0,
      };
    });

    found += voters.length;
    flagged += voters.filter((v) => v.needsReview).length;
    await o.onPage?.({ pageNo, boxes: grid.boxes.length, suspicious: grid.suspicious, voters });
  }

  return { expectedCount, found, flagged, suspiciousPages };
}
