// Browser-side PDF rendering (spec §10 step 1). Lazy-loaded: pdf.js never ships
// on pages that don't process a document. Worker, fonts and cmaps are served from
// /public/pdfjs (copied by scripts/copy-assets.ts), so CSP stays 'self'-only.

import type { PDFDocumentProxy } from "pdfjs-dist";
import type { RgbaImage } from "./image";

export const RENDER_DPI = 200;
const ASSETS = "/pdfjs";

export type LoadedPdf = { doc: PDFDocumentProxy; destroy: () => Promise<void> };

export async function loadPdf(data: ArrayBuffer): Promise<LoadedPdf> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = `${ASSETS}/pdf.worker.min.mjs`;
  const task = pdfjs.getDocument({
    data: new Uint8Array(data),
    // spec §7 asked for isEvalSupported:false; pdf.js 6 removed eval entirely (and CSP blocks it anyway).
    standardFontDataUrl: `${ASSETS}/standard_fonts/`,
    cMapUrl: `${ASSETS}/cmaps/`,
    cMapPacked: true,
  });
  return { doc: await task.promise, destroy: () => task.destroy() };
}

/** Render one page (1-based) to RGBA pixels at RENDER_DPI. */
export async function renderPage(doc: PDFDocumentProxy, pageNo: number, dpi = RENDER_DPI): Promise<RgbaImage> {
  const page = await doc.getPage(pageNo);
  const viewport = page.getViewport({ scale: dpi / 72 });
  const canvas = new OffscreenCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvas: canvas as unknown as HTMLCanvasElement, canvasContext: ctx as unknown as CanvasRenderingContext2D, viewport }).promise;
  page.cleanup();
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}
