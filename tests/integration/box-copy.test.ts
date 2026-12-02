// Box copy fidelity on the real voter list (path from SAMPLE_VOTER_PDF; personal data, never
// committed; skipped when absent). The voter data must never change. Two independent proofs:
//
// 1. Structure. In the saved output file, the copied page drawing is the government's own,
//    byte for byte: its content stream equals the source page's and every font, image and
//    other resource is identical. Around it there is only a clip, a uniform scale and a move.
//
// 2. Pixels. Every detected box, copied, is rendered and compared with the same area of the
//    original at the same resolution and pixel alignment. A renderer anti-aliases (and
//    resamples images) a little differently once a drawing is moved, so grey levels may differ
//    slightly; what may NOT happen, and what any changed, missing or extra character causes:
//    - an ink pixel (darker than 64) with no ink within 1 px in the other render, either way;
//    - for the original (vector) PDF, any pixel flipping between ink and paper (> 191) at all;
//    - anything leaking in from outside the box.
//    For the original (vector) PDF and a scanned copy of it, at 1× and 2× scale.
import { beforeAll, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { createCanvas } from "@napi-rs/canvas";
import {
  PDFArray,
  PDFContentStream,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRawStream,
  PDFRef,
  decodePDFRawStream,
  degrees,
  type PDFContext,
} from "pdf-lib";
import { detectGrid } from "@/lib/ocr/detectGrid";
import { SourcePages, drawBox, toPointBox, type FractionBox, type PointBox } from "@/lib/pdf/box-copy";
import type { RgbaImage } from "@/lib/ocr/image";
import { renderPdfBytes, renderPdfPages } from "../helpers/pdf";

const sample = process.env.SAMPLE_VOTER_PDF;
const have = !!sample && existsSync(sample);

const DETECT_DPI = 200;
const R = 4; // output render: 4 px per point (288 dpi)
const MARGIN_PX = 12;

type Found = { page: number; box: FractionBox };

/** Detect every voter box, as fractions of its rendered page. */
async function findBoxes(path: string): Promise<Found[]> {
  const pages = await renderPdfPages(path, DETECT_DPI);
  const src = await PDFDocument.load(new Uint8Array(await Bun.file(path).arrayBuffer()));
  const out: Found[] = [];
  pages.forEach((img, page) => {
    const view = src.getPage(page).getCropBox();
    const W = (view.width * DETECT_DPI) / 72;
    const H = (view.height * DETECT_DPI) / 72;
    for (const b of detectGrid(img).boxes) out.push({ page, box: { x: b.x / W, y: b.y / H, w: b.w / W, h: b.h / H } });
  });
  return out;
}

/** A "scanned" copy: each page rendered to a 200 dpi PNG and placed full-page, nothing else. */
async function scannedCopy(path: string): Promise<Uint8Array> {
  const src = await PDFDocument.load(new Uint8Array(await Bun.file(path).arrayBuffer()));
  const imgs = await renderPdfPages(path, DETECT_DPI);
  const doc = await PDFDocument.create();
  for (const [i, img] of imgs.entries()) {
    const c = createCanvas(img.width, img.height);
    const ctx = c.getContext("2d");
    const id = ctx.createImageData(img.width, img.height);
    id.data.set(img.data);
    ctx.putImageData(id, 0, 0);
    const png = await doc.embedPng(c.toBuffer("image/png"));
    const v = src.getPage(i).getCropBox();
    doc.addPage([v.width, v.height]).drawImage(png, { x: 0, y: 0, width: v.width, height: v.height });
  }
  return doc.save();
}

/** Darkest channel of a pixel. */
const lum = (img: RgbaImage, x: number, y: number) => {
  const k = (y * img.width + x) * 4;
  return Math.min(img.data[k], img.data[k + 1], img.data[k + 2]);
};

type Compare = {
  boxes: number;
  pixels: number;
  /** pixels that differ at all (anti-aliasing, resampling) and the largest difference */
  differing: number;
  maxDelta: number;
  /** ink pixels compared (every 5th counted) */
  inkChecked: number;
  /** pixels that are ink in one render and paper (> 191) in the other */
  flips: number;
  /** ink pixels with no ink (< 128) within 1 px in the other render: must be 0 */
  inkUnmatched: number;
  /** pixels outside the clip that are not blank: must be 0 */
  leaked: number;
};

/** Is there ink (darker than 128) in the 3×3 neighbourhood of (x, y)? */
function inkNear(img: RgbaImage, x: number, y: number): boolean {
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (lum(img, x + i, y + j) < 128) return true;
  return false;
}

/**
 * Copies every box at `scale` into its own output page, aligned so that output pixel
 * (x + dx, y + dy) shows exactly what source pixel (x, y) shows at R × scale px/pt, then
 * compares them (2 px inset from the clip edge, whose anti-aliasing legitimately differs).
 */
async function copyAndCompare(sourcePdf: Uint8Array, found: Found[], scale: number, nudge = 0): Promise<Compare> {
  const Rs = R * scale;
  const out = await PDFDocument.create();
  const pages = await SourcePages.load(out, sourcePdf);
  const plan: { found: Found; pb: PointBox; dx: number; dy: number }[] = [];

  for (const f of found) {
    const srcPage = pages.page(f.page);
    const view = srcPage.getCropBox();
    const pb = toPointBox(srcPage, f.box);
    const viewTop = view.y + view.height;
    const H = pb.height * scale + 12;
    // integer pixel shifts, then the placement (in points) that realises them exactly
    const dx = Math.round(MARGIN_PX - (pb.left - view.x) * Rs);
    const dy = Math.round(MARGIN_PX - (viewTop - pb.bottom - pb.height) * Rs);
    const x = (dx + Rs * (pb.left - view.x)) / R;
    const y = (H * R + Rs * pb.bottom - viewTop * Rs - dy) / R;
    const page = out.addPage([pb.width * scale + 12, H]);
    // `nudge` (points, tests of the test only): moves the drawing inside the clip
    const shifted = { ...pb, left: pb.left + nudge };
    drawBox(page, await pages.embedded(f.page), shifted, { x, y, scale });
    plan.push({ found: f, pb, dx, dy });
  }

  const srcImgs = await renderPdfBytes(sourcePdf, Rs);
  const outImgs = await renderPdfBytes(await out.save(), R);
  const res: Compare = { boxes: 0, pixels: 0, differing: 0, maxDelta: 0, inkChecked: 0, flips: 0, inkUnmatched: 0, leaked: 0 };

  for (const [i, p] of plan.entries()) {
    const a = srcImgs[p.found.page];
    const b = outImgs[i];
    const view = pages.page(p.found.page).getCropBox();
    const viewTop = view.y + view.height;
    const x0 = Math.ceil((p.pb.left - view.x) * Rs) + 2;
    const x1 = Math.floor((p.pb.left + p.pb.width - view.x) * Rs) - 2;
    const y0 = Math.ceil((viewTop - p.pb.bottom - p.pb.height) * Rs) + 2;
    const y1 = Math.floor((viewTop - p.pb.bottom) * Rs) - 2;
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const va = lum(a, x, y);
        const vb = lum(b, x + p.dx, y + p.dy);
        const d = Math.abs(va - vb);
        res.pixels++;
        if (d > 0) res.differing++;
        if (d > res.maxDelta) res.maxDelta = d;
        if (va < 64 && (x + y) % 5 === 0) res.inkChecked++;
        if ((va < 64 && vb > 191) || (va > 191 && vb < 64)) res.flips++;
        if (va < 64 && !inkNear(b, x + p.dx, y + p.dy)) res.inkUnmatched++;
        if (vb < 64 && !inkNear(a, x, y)) res.inkUnmatched++;
      }
    }
    // a ring 6–8 px outside the clip must be untouched white: nothing else of the page leaks in
    for (let y = y0 - 8; y < y1 + 8; y++) {
      for (const x of [x0 - 8, x1 + 7]) if (lum(b, x + p.dx, y + p.dy) < 250) res.leaked++;
    }
    for (let x = x0 - 8; x < x1 + 8; x++) {
      for (const y of [y0 - 8, y1 + 7]) if (lum(b, x + p.dx, y + p.dy) < 250) res.leaked++;
    }
    res.boxes++;
  }
  return res;
}

/**
 * Canonical digest of a PDF object graph: refs resolved, dictionary keys sorted, streams by
 * their raw bytes plus dictionary (Length aside). Equal digests = identical content.
 */
function digest(ctx: PDFContext, obj: unknown): string {
  const seen = new Map<string, string>();
  const walk = (o: unknown, depth: number): string => {
    if (depth > 64) throw new Error("object graph too deep");
    if (o instanceof PDFRef) {
      const key = o.toString();
      if (seen.has(key)) return seen.get(key)!;
      seen.set(key, "@cycle");
      const v = walk(ctx.lookup(o), depth + 1);
      seen.set(key, v);
      return v;
    }
    if (o instanceof PDFDict) {
      const entries = o
        .entries()
        .map(([k, v]) => [k.toString(), v] as const)
        .filter(([k]) => k !== "/Length")
        .sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0));
      return "{" + entries.map(([k, v]) => k + ":" + walk(v, depth + 1)).join(",") + "}";
    }
    if (o instanceof PDFArray) return "[" + o.asArray().map((v) => walk(v, depth + 1)).join(",") + "]";
    if (o instanceof PDFRawStream) return "stream" + walk(o.dict, depth + 1) + createHash("sha256").update(o.getContents()).digest("hex");
    return String(o);
  };
  return createHash("sha256").update(walk(obj, 0)).digest("hex");
}

describe.skipIf(!have)("box copy keeps the government box unchanged", () => {
  let found: Found[];
  let original: Uint8Array;
  let scanned: Uint8Array;

  beforeAll(async () => {
    found = await findBoxes(sample!);
    original = new Uint8Array(await Bun.file(sample!).arrayBuffer());
    scanned = await scannedCopy(sample!);
  }, 120_000);

  test("all 66 voter boxes are found", () => {
    expect(found.length).toBe(66);
  });

  for (const kind of ["original", "scanned"] as const) {
    test(`${kind}: the saved file's copied drawing is the government's own, byte for byte`, async () => {
      const source = kind === "original" ? original : scanned;
      const out = await PDFDocument.create();
      const pages = await SourcePages.load(out, source);
      for (let i = 0; i < pages.pageCount; i++) {
        const page = out.addPage([100, 100]);
        drawBox(page, await pages.embedded(i), { left: 0, bottom: 0, width: 10, height: 10 }, { x: 0, y: 0, scale: 1 });
      }
      const saved = await PDFDocument.load(await out.save());
      const src = await PDFDocument.load(source);
      expect(saved.getPageCount()).toBe(src.getPageCount());

      for (let i = 0; i < src.getPageCount(); i++) {
        // the one Form XObject output page i draws
        const res = saved.getPage(i).node.normalizedEntries().XObject;
        const keys = res.keys();
        expect(keys.length).toBe(1);
        const xobj = saved.context.lookup(res.get(keys[0])) as PDFRawStream;
        const copied = decodePDFRawStream(xobj).decode();

        // the source page's content streams, decoded and joined with a newline after each
        const contents = src.getPage(i).node.normalizedEntries().Contents!;
        const parts: Uint8Array[] = [];
        for (let k = 0; k < contents.size(); k++) {
          const st = contents.lookup(k);
          parts.push(st instanceof PDFContentStream ? st.getUnencodedContents() : decodePDFRawStream(st as PDFRawStream).decode());
          parts.push(new Uint8Array([10]));
        }
        expect(Buffer.from(copied).equals(Buffer.concat(parts))).toBe(true);

        // fonts, images and every other resource: identical object graphs
        const srcRes = src.getPage(i).node.normalizedEntries().Resources;
        expect(digest(saved.context, xobj.dict.get(PDFName.of("Resources")))).toBe(digest(src.context, srcRes));
      }
    });
  }

  // 1× on every box; 2× on one full page of boxes (enough to prove scaling, and it is slow).
  const cases = [
    { scale: 1, pick: (f: Found[]) => f },
    { scale: 2, pick: (f: Found[]) => f.filter((x) => x.page === 3) },
  ];
  for (const { scale, pick } of cases) {
    for (const kind of ["original", "scanned"] as const) {
      test(`${kind}, ${scale}×: every stroke where it was${kind === "original" ? ", no ink/paper flip" : ""}, nothing leaks`, async () => {
        const boxes = pick(found);
        const r = await copyAndCompare(kind === "original" ? original : scanned, boxes, scale);
        console.log(`${kind} ${scale}×`, r);
        expect(r.boxes).toBe(boxes.length);
        expect(r.inkChecked).toBeGreaterThan(boxes.length * 1000); // real text was compared
        expect(r.inkUnmatched).toBe(0);
        if (kind === "original") expect(r.flips).toBe(0);
        expect(r.leaked).toBe(0);
      }, 300_000);
    }
  }

  test("the check catches a wrong copy: drawing half a point out of place fails it", async () => {
    const r = await copyAndCompare(original, found.filter((f) => f.page === 3), 1, 0.5);
    expect(r.inkUnmatched).toBeGreaterThan(1000);
    expect(r.flips).toBeGreaterThan(1000);
  }, 120_000);

  test("each source page is stored once per output page, however many boxes use it", async () => {
    const out = await PDFDocument.create();
    const pages = await SourcePages.load(out, original);
    const page = out.addPage([842, 595]);
    const some = found.filter((f) => f.page === 3 || f.page === 4);
    for (const f of some) drawBox(page, await pages.embedded(f.page), toPointBox(pages.page(f.page), f.box), { x: 10, y: 10, scale: 1 });
    expect(page.node.normalizedEntries().XObject.keys().length).toBe(2);
  });

  test("rotated source pages and boxes outside the page are refused", async () => {
    const doc = await PDFDocument.load(original);
    doc.getPage(2).setRotation(degrees(90));
    expect(() => toPointBox(doc.getPage(2), { x: 0.1, y: 0.1, w: 0.2, h: 0.1 })).toThrow(/rotated/);
    expect(() => toPointBox(doc.getPage(3), { x: 0.9, y: 0.1, w: 0.2, h: 0.1 })).toThrow(/outside/);
  });
});
