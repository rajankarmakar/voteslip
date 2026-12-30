// PR 6: slip PDF composition (lib/pdf/slip.ts) on a synthetic voter list (no personal data).
import { beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import jsQR from "jsqr";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { PDFDocument, PDFName, PDFRawStream, PDFStream } from "pdf-lib";
import { createCanvas } from "@napi-rs/canvas";
import { A4_LANDSCAPE, A4_PORTRAIT, BANNER, BANNER_SCALE, bannerCellOrigin, bannerFrameOperators, cellOrigin, composePart, frameOperators, type SlipSpec } from "@/lib/pdf/slip";
import { bannerSpec } from "@/lib/slips/banner-layout";
import { classicSheet } from "@/lib/slips/classic-layout";
import { a4, type Orientation } from "@/lib/slips/sheet";
import { BOLD_STROKE_EM, fitLine, runOperators, shape } from "@/lib/pdf/text";
import { partsFor, type SlipsPerPage } from "@/lib/slips/order";
import type { RgbaImage } from "@/lib/ocr/image";
import { renderPdfPage } from "../helpers/pdf";
import { syntheticVoterList } from "../helpers/synthetic-list";

const URL_ = "https://voteslip.example/p/0123456789abcdef";

const spec = (perPage: SlipsPerPage): SlipSpec => ({
  perPage,
  qrUrl: URL_,
  text: {
    line1: "আসন্ন ত্রয়োদশ জাতীয় সংসদ নির্বাচন-২০২৬",
    line2: "কুমিল্লা-০৭ (চান্দিনা) আসন",
    footer: "প্রচারে: দোকান",
    centerName: "রহিমপুর সরকারি প্রাথমিক বিদ্যালয়",
    areaName: "তেতুইতলা",
    wardNo: 9,
    digits: "bn",
  },
});

/** Indirect streams of an XObject subtype (/Form or /Image) in a saved PDF. */
const countSubtype = (doc: PDFDocument, subtype: string) =>
  doc.context
    .enumerateIndirectObjects()
    .filter(([, o]) => (o instanceof PDFStream || o instanceof PDFRawStream) && String(o.dict.get(PDFName.of("Subtype"))) === subtype).length;

const PX = 4; // pixels per point for rendering checks

/** The rendered pixels of one slot's cell. */
function cell(img: RgbaImage, perPage: SlipsPerPage, slot: number, orientation: Orientation = "landscape") {
  const at = cellOrigin(perPage, slot, orientation);
  const { slip } = classicSheet(perPage, orientation);
  const h = slip.h;
  const x0 = Math.round(at.x * PX);
  const y0 = Math.round((a4(orientation).h - at.y - h) * PX);
  const w = Math.round(slip.w * PX);
  const hh = Math.round(h * PX);
  const data = new Uint8ClampedArray(w * hh * 4);
  for (let y = 0; y < hh; y++) {
    const src = ((y0 + y) * img.width + x0) * 4;
    data.set(img.data.subarray(src, src + w * 4), y * w * 4);
  }
  return { data, width: w, height: hh };
}

const inkPixels = (c: { data: Uint8ClampedArray }) => {
  let n = 0;
  for (let i = 0; i < c.data.length; i += 4) if (c.data[i] < 128) n++;
  return n;
};

async function pageText(pdf: Uint8Array, pageIndex: number): Promise<string> {
  const assets = join(import.meta.dir, "..", "..", "node_modules", "pdfjs-dist");
  const task = pdfjs.getDocument({ data: pdf.slice(), verbosity: 0, standardFontDataUrl: join(assets, "standard_fonts") + "/" });
  const page = await (await task.promise).getPage(pageIndex + 1);
  const t = await page.getTextContent();
  await task.destroy();
  return t.items.map((i) => ("str" in i ? i.str : "")).join(" ");
}

describe("slip PDF", () => {
  let list: Awaited<ReturnType<typeof syntheticVoterList>>;
  beforeAll(async () => {
    list = await syntheticVoterList(40);
  });

  test("one A4 landscape sheet per P, one shared frame object", async () => {
    for (const k of [6, 4] as const) {
      const part = partsFor(40, k)[0];
      const pdf = await composePart(list.pdf, list.voters, spec(k), part);
      const doc = await PDFDocument.load(pdf);
      expect(doc.getPageCount()).toBe(Math.ceil(40 / k));
      const { width, height } = doc.getPage(0).getSize();
      expect([width, height]).toEqual([A4_LANDSCAPE.w, A4_LANDSCAPE.h]);
      // Form XObjects: the frame once, plus each source page once (40 voters → 3 source pages).
      expect(countSubtype(doc, "/Form")).toBe(1 + 3);
    }
  });

  test("typed Bangla text is drawn as outlines: the only text in the file is the copied boxes'", async () => {
    const pdf = await composePart(list.pdf, list.voters, spec(6), partsFor(40, 6)[0]);
    const text = await pageText(pdf, 0);
    expect(text).toContain("Voter 001"); // from the government (here: synthetic) page, unchanged
    expect(text).not.toMatch(/[ঀ-৿]/); // no Bangla text objects: nothing to re-flow or substitute
  });

  test("cut-and-stack placement; empty slots after the last voter stay blank", async () => {
    // 40 voters, 6 per page → 7 sheets; the last sheet holds 7, 14, 21, 28, 35 and one empty slot.
    const pdf = await composePart(list.pdf, list.voters, spec(6), partsFor(40, 6)[0]);
    const last = await renderPdfPage(pdf, 6, PX);
    for (let s = 0; s < 5; s++) expect(inkPixels(cell(last, 6, s))).toBeGreaterThan(1000);
    expect(inkPixels(cell(last, 6, 5))).toBe(0);
  });

  test("the QR code scans to the list's public address (6 and 4 per page)", async () => {
    for (const k of [6, 4] as const) {
      const pdf = await composePart(list.pdf, list.voters, spec(k), partsFor(40, k)[0]);
      const img = await renderPdfPage(pdf, 0, PX);
      const c = cell(img, k, 0);
      expect(jsQR(c.data, c.width, c.height)?.data).toBe(URL_);
    }
  });

  test("portrait: A4 portrait, one column of slips inside the page; the QR still scans", async () => {
    for (const k of [6, 4] as const) {
      const pdf = await composePart(list.pdf, list.voters, { ...spec(k), orientation: "portrait" }, partsFor(40, k)[0]);
      const doc = await PDFDocument.load(pdf);
      const { width, height } = doc.getPage(0).getSize();
      expect([width, height]).toEqual([A4_PORTRAIT.w, A4_PORTRAIT.h]);
      const { slip } = classicSheet(k, "portrait");
      for (let s = 0; s < k; s++) {
        const at = cellOrigin(k, s, "portrait");
        expect(at.x).toBeGreaterThan(0);
        expect(at.y).toBeGreaterThan(0);
        expect(at.x + slip.w).toBeLessThan(A4_PORTRAIT.w);
        expect(at.y + slip.h).toBeLessThan(A4_PORTRAIT.h);
        if (s > 0) expect(at.y).toBeLessThan(cellOrigin(k, s - 1, "portrait").y); // down the one column
      }
      const img = await renderPdfPage(pdf, 0, PX);
      const c = cell(img, k, 0, "portrait");
      expect(jsQR(c.data, c.width, c.height)?.data).toBe(URL_);
    }
  });

  test("no poster on paper: the frame embeds no image (the poster is on the QR page)", async () => {
    const pdf = await composePart(list.pdf, list.voters, spec(6), partsFor(40, 6)[0]);
    expect(countSubtype(await PDFDocument.load(pdf), "/Image")).toBe(0);
  });

  test("a voter on a missing source page stops the file (nothing half-printed)", async () => {
    const bad = list.voters.map((v, i) => (i === 3 ? { ...v, pageNo: 99 } : v));
    await expect(composePart(list.pdf, bad, spec(6), partsFor(40, 6)[0])).rejects.toThrow(/no source page/);
  });
});

/** The rendered pixels of one banner slot's cell. */
function bannerCell(img: RgbaImage, slot: number, perPage: SlipsPerPage = 6, orientation: Orientation = "landscape") {
  const at = bannerCellOrigin(slot, perPage, orientation);
  const B = bannerSpec(perPage, orientation);
  const w = Math.round(B.w * BANNER_SCALE * PX);
  const h = Math.round(B.h * BANNER_SCALE * PX);
  const x0 = Math.round(at.x * PX);
  const y0 = Math.round((a4(orientation).h - at.y) * PX) - h;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const src = ((y0 + y) * img.width + x0) * 4;
    data.set(img.data.subarray(src, src + w * 4), y * w * 4);
  }
  return { data, width: w, height: h };
}

/** A small grey JPEG standing in for the list's picture. */
function picture(): Uint8Array {
  const c = createCanvas(400, 200);
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#555";
  ctx.fillRect(0, 0, 400, 200);
  return new Uint8Array(c.toBuffer("image/jpeg"));
}

describe("slip PDF: banner design", () => {
  let list: Awaited<ReturnType<typeof syntheticVoterList>>;
  const banner = (): SlipSpec => ({ ...spec(6), design: "banner" });
  beforeAll(async () => {
    list = await syntheticVoterList(40);
  });

  test("3 × 2 on A4 landscape, every slot inside the page", async () => {
    const pdf = await composePart(list.pdf, list.voters, banner(), partsFor(40, 6)[0], picture());
    const doc = await PDFDocument.load(pdf);
    expect(doc.getPageCount()).toBe(7);
    for (let s = 0; s < 6; s++) {
      const at = bannerCellOrigin(s);
      expect(at.x).toBeGreaterThan(0);
      expect(at.y).toBeGreaterThan(0);
      expect(at.x + BANNER.w * BANNER_SCALE).toBeLessThan(A4_LANDSCAPE.w);
      expect(at.y + BANNER.h * BANNER_SCALE).toBeLessThan(A4_LANDSCAPE.h);
    }
    // slot 1 is under slot 0, slot 2 to its right (cut-and-stack runs down each column)
    expect(bannerCellOrigin(1).x).toBe(bannerCellOrigin(0).x);
    expect(bannerCellOrigin(1).y).toBeLessThan(bannerCellOrigin(0).y);
    expect(bannerCellOrigin(2).y).toBe(bannerCellOrigin(0).y);
  });

  test("the picture is embedded once and printed; no QR code", async () => {
    const pdf = await composePart(list.pdf, list.voters, banner(), partsFor(40, 6)[0], picture());
    const doc = await PDFDocument.load(pdf);
    expect(countSubtype(doc, "/Image")).toBe(1);
    const img = await renderPdfPage(pdf, 0, PX);
    const c = bannerCell(img, 0);
    expect(jsQR(c.data, c.width, c.height)).toBeNull();
    expect(inkPixels(c)).toBeGreaterThan(20000); // the grey banner is mostly dark
  });

  test("without a picture: text banner, no image; voter boxes copied unchanged", async () => {
    const pdf = await composePart(list.pdf, list.voters, banner(), partsFor(40, 6)[0]);
    expect(countSubtype(await PDFDocument.load(pdf), "/Image")).toBe(0);
    const text = await pageText(pdf, 0);
    expect(text).toContain("Voter 001");
    expect(text).not.toMatch(/[ঀ-৿]/);
  });

  test("empty slots after the last voter stay blank", async () => {
    const pdf = await composePart(list.pdf, list.voters, banner(), partsFor(40, 6)[0]);
    const last = await renderPdfPage(pdf, 6, PX);
    for (let s = 0; s < 5; s++) expect(inkPixels(bannerCell(last, s))).toBeGreaterThan(1000);
    expect(inkPixels(bannerCell(last, 5))).toBe(0);
  });

  test("4 per page: A4 portrait sheets of 2 × 2, cut-and-stack, the picture embedded once", async () => {
    const pdf = await composePart(list.pdf, list.voters, { ...banner(), perPage: 4 }, partsFor(40, 4)[0], picture());
    const doc = await PDFDocument.load(pdf);
    expect(doc.getPageCount()).toBe(10);
    const { width, height } = doc.getPage(0).getSize();
    expect([width, height]).toEqual([A4_PORTRAIT.w, A4_PORTRAIT.h]);
    expect(countSubtype(doc, "/Image")).toBe(1);
    // 40 voters → 10 sheets: sheet 1 holds 1, 11, 21, 31
    const text = await pageText(pdf, 0);
    for (const n of ["001", "011", "021", "031"]) expect(text).toContain(`Voter ${n}`);
  });

  test("either way up at either size: the chosen A4 sheet, slots inside it, every voter printed", async () => {
    const cases = [
      [6, "portrait", A4_PORTRAIT, ["001", "008", "015", "022", "029", "036"]],
      [4, "landscape", A4_LANDSCAPE, ["001", "011", "021", "031"]],
    ] as const;
    for (const [k, o, page, first] of cases) {
      const pdf = await composePart(list.pdf, list.voters, { ...banner(), perPage: k, orientation: o }, partsFor(40, k)[0], picture());
      const doc = await PDFDocument.load(pdf);
      const { width, height } = doc.getPage(0).getSize();
      expect([width, height]).toEqual([page.w, page.h]);
      const B = bannerSpec(k, o);
      for (let s = 0; s < k; s++) {
        const at = bannerCellOrigin(s, k, o);
        expect(at.x).toBeGreaterThan(0);
        expect(at.y).toBeGreaterThan(0);
        expect(at.x + B.w * BANNER_SCALE).toBeLessThan(page.w);
        expect(at.y + B.h * BANNER_SCALE).toBeLessThan(page.h);
      }
      const text = await pageText(pdf, 0);
      for (const n of first) expect(text).toContain(`Voter ${n}`);
      const img = await renderPdfPage(pdf, 0, PX);
      expect(inkPixels(bannerCell(img, 0, k, o))).toBeGreaterThan(20000); // the grey picture is printed
    }
  });

  test("a non-image picture is refused", async () => {
    await expect(composePart(list.pdf, list.voters, banner(), partsFor(40, 6)[0], new Uint8Array([1, 2, 3, 4]))).rejects.toThrow(/JPEG or PNG/);
  });
});

describe("text sizes and weights", () => {
  test("a bigger headline prints bigger and takes room from the voter box", () => {
    const base = frameOperators(spec(6));
    const big = frameOperators({ ...spec(6), style: { line1: { size: 40, weight: 900 } } });
    expect(big.layout.voterArea.h).toBeCloseTo(base.layout.voterArea.h - (40 - 30) * 1.2);
    // the defaults, given or not, draw the same slip
    const same = frameOperators({ ...spec(6), style: {} });
    expect(same.ops.map(String)).toEqual(base.ops.map(String));
  });

  test("a weight changes how the line is drawn: regular is a plain fill", () => {
    const plain = frameOperators({ ...spec(6), style: { line1: { size: 30, weight: 400 } } }).ops.map(String);
    const bold = frameOperators(spec(6)).ops.map(String);
    expect(bold.filter((o) => o === "B").length).toBeGreaterThan(plain.filter((o) => o === "B").length);
  });

  test("banner: centre, area and ward follow their own sizes", () => {
    const sp = { ...spec(6), design: "banner" as const };
    const base = bannerFrameOperators(sp, null).ops.map(String).join("\n");
    const small = bannerFrameOperators({ ...sp, style: { center: { size: 26, weight: 500 } } }, null).ops.map(String).join("\n");
    expect(small).not.toBe(base);
  });
});

describe("Bangla text", () => {
  test("HarfBuzz forms conjuncts: ক্ষ is one glyph, not three", () => {
    expect(shape("ক্ষ", "sans", 400).glyphs.length).toBe(1);
  });

  test("too-long lines shrink, then end in … within the width", () => {
    const style = { family: "sans" as const, weight: 400, size: 20 };
    const long = "রহিমপুর সরকারি প্রাথমিক বিদ্যালয় ".repeat(6);
    const r = fitLine(long, style, 300);
    expect((r.run.advance * r.size) / r.run.upem).toBeLessThanOrEqual(300);
    expect(r.size).toBeLessThan(20);
    const short = fitLine("ওয়ার্ড: ০৯", style, 300);
    expect(short.size).toBe(20);
  });

  test("a bigger size never cuts what the default prints: it shrinks to fit first", () => {
    const headline = "আসন্ন ত্রয়োদশ জাতীয় সংসদ নির্বাচন-২০২৬";
    const run = shape(headline, "kalpurush", 900);
    const widthAt = (size: number) => (run.advance * size) / run.upem;
    // room for the line at 47: the default (62) may shrink to 44.6 and fits it whole,
    // while 70 alone may only shrink to 50.4
    const room = widthAt(47);
    expect(fitLine(headline, { family: "kalpurush", weight: 900, size: 62 }, room).run.glyphs.length).toBe(run.glyphs.length);
    const noFloor = fitLine(headline, { family: "kalpurush", weight: 900, size: 70 }, room);
    expect(noFloor.run.glyphs.length).toBeLessThan(run.glyphs.length); // cut with …
    const big = fitLine(headline, { family: "kalpurush", weight: 900, size: 70, base: 62 }, room);
    expect(big.run.glyphs.length).toBe(run.glyphs.length); // whole, shrunk to the width
    expect(big.size).toBeCloseTo(47, 1);
  });

  test("slips print in Kalpurush: conjuncts shape, nothing is missing", () => {
    const run = shape("কর্মী শক্তি স্বাক্ষর ক্ষ্ম", "kalpurush", 400);
    expect(run.glyphs.length).toBeLessThan([..."কর্মী শক্তি স্বাক্ষর ক্ষ্ম"].length);
    expect(shape("ক্ষ", "kalpurush", 400).glyphs.length).toBe(1);
  });

  test("Kalpurush has one weight, so bold is drawn: a stroke that grows with the weight", () => {
    expect(shape("ভোট", "kalpurush", 400).stroke).toBe(0);
    const w700 = shape("ভোট", "kalpurush", 700);
    const w900 = shape("ভোট", "kalpurush", 900);
    expect(w700.stroke).toBeGreaterThan(0);
    expect(w900.stroke).toBeCloseTo(w900.upem * BOLD_STROKE_EM);
    // the stroke spills past both ends, so the measured width grows by it
    expect(w900.advance - shape("ভোট", "kalpurush", 400).advance).toBeCloseTo(w900.stroke);
    const ops = runOperators(w900, 0, 0, 20).map(String);
    expect(ops).toContain("B"); // fill and stroke
    expect(ops).not.toContain("f");
    expect(ops[0]).toBe("q");
    expect(ops.at(-1)).toBe("Q");
    // a variable font (Noto) keeps its own bold: no stroke, plain fill
    expect(shape("ভোট", "sans", 900).stroke).toBe(0);
    expect(runOperators(shape("ভোট", "sans", 900), 0, 0, 20).map(String)).not.toContain("B");
  });
});
