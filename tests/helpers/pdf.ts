// Test-only PDF rendering: same pdf.js version as the browser, Node canvas instead of OffscreenCanvas.
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { createCanvas } from "@napi-rs/canvas";
import { join } from "node:path";
import type { RgbaImage } from "@/lib/ocr/image";

const assets = join(import.meta.dir, "..", "..", "node_modules", "pdfjs-dist");

export async function renderPdfPages(path: string, dpi = 200): Promise<RgbaImage[]> {
  const data = new Uint8Array(await Bun.file(path).arrayBuffer());
  const task = pdfjs.getDocument({
    data,
    standardFontDataUrl: join(assets, "standard_fonts") + "/",
    cMapUrl: join(assets, "cmaps") + "/",
    cMapPacked: true,
    verbosity: 0,
  });
  const doc = await task.promise;
  const pages: RgbaImage[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const vp = page.getViewport({ scale: dpi / 72 });
    const canvas = createCanvas(Math.ceil(vp.width), Math.ceil(vp.height));
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await page.render({ canvas: canvas as any, canvasContext: ctx as any, viewport: vp }).promise;
    pages.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
  }
  await task.destroy();
  return pages;
}

/** Renders one page (0-based) of PDF bytes at `pxPerPt` pixels per point (1 = 72 dpi). */
export async function renderPdfPage(data: Uint8Array, pageIndex: number, pxPerPt: number): Promise<RgbaImage> {
  const task = pdfjs.getDocument({
    data: data.slice(), // pdf.js takes ownership of the buffer
    standardFontDataUrl: join(assets, "standard_fonts") + "/",
    cMapUrl: join(assets, "cmaps") + "/",
    cMapPacked: true,
    verbosity: 0,
  });
  const doc = await task.promise;
  const page = await doc.getPage(pageIndex + 1);
  const vp = page.getViewport({ scale: pxPerPt });
  const canvas = createCanvas(Math.ceil(vp.width), Math.ceil(vp.height));
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await page.render({ canvas: canvas as any, canvasContext: ctx as any, viewport: vp }).promise;
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  await task.destroy();
  return img;
}

/** Renders every page of PDF bytes at `pxPerPt`, opening the document once. */
export async function renderPdfBytes(data: Uint8Array, pxPerPt: number): Promise<RgbaImage[]> {
  const task = pdfjs.getDocument({
    data: data.slice(),
    standardFontDataUrl: join(assets, "standard_fonts") + "/",
    cMapUrl: join(assets, "cmaps") + "/",
    cMapPacked: true,
    verbosity: 0,
  });
  const doc = await task.promise;
  const out: RgbaImage[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const vp = page.getViewport({ scale: pxPerPt });
    const canvas = createCanvas(Math.ceil(vp.width), Math.ceil(vp.height));
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await page.render({ canvas: canvas as any, canvasContext: ctx as any, viewport: vp }).promise;
    out.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
    page.cleanup();
  }
  await task.destroy();
  return out;
}
