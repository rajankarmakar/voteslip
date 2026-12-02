// PR 6: slip PDF composition (lib/pdf/slip.ts) on a synthetic voter list (no personal data).
import { beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { createCanvas } from "@napi-rs/canvas";
import jsQR from "jsqr";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { PDFDocument, PDFName, PDFRawStream, PDFStream } from "pdf-lib";
import { A4_LANDSCAPE, SLIP_SCALE, cellOrigin, composePart, type SlipSpec } from "@/lib/pdf/slip";
import { fitLine, shape } from "@/lib/pdf/text";
import { partsFor, type SlipsPerPage } from "@/lib/slips/order";
import type { RgbaImage } from "@/lib/ocr/image";
import { renderPdfPage } from "../helpers/pdf";
import { syntheticVoterList } from "../helpers/synthetic-list";

const URL_ = "https://voteslip.example/p/0123456789abcdef";

const spec = (perPage: SlipsPerPage, poster: Uint8Array | null = null): SlipSpec => ({
  perPage,
  qrUrl: URL_,
  poster,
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
function cell(img: RgbaImage, perPage: SlipsPerPage, slot: number) {
  const at = cellOrigin(perPage, slot);
  const h = (perPage === 6 ? 500 : 772) * SLIP_SCALE;
  const x0 = Math.round(at.x * PX);
  const y0 = Math.round((A4_LANDSCAPE.h - at.y - h) * PX);
  const w = Math.round(1120 * SLIP_SCALE * PX);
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

  test("poster: embedded once as an image instead of the ballot box", async () => {
    const canvas = createCanvas(300, 400);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#c00";
    ctx.fillRect(0, 0, 300, 400);
    const jpeg = new Uint8Array(canvas.toBuffer("image/jpeg"));
    const pdf = await composePart(list.pdf, list.voters, spec(6, jpeg), partsFor(40, 6)[0]);
    const doc = await PDFDocument.load(pdf);
    expect(countSubtype(doc, "/Image")).toBe(1);
    // Red poster pixels inside the first slip.
    const c = cell(await renderPdfPage(pdf, 0, PX), 6, 0);
    let red = 0;
    for (let i = 0; i < c.data.length; i += 4) if (c.data[i] > 180 && c.data[i + 1] < 60) red++;
    expect(red).toBeGreaterThan(1000);
  });

  test("a voter on a missing source page stops the file (nothing half-printed)", async () => {
    const bad = list.voters.map((v, i) => (i === 3 ? { ...v, pageNo: 99 } : v));
    await expect(composePart(list.pdf, bad, spec(6), partsFor(40, 6)[0])).rejects.toThrow(/no source page/);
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
});
