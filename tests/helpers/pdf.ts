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
