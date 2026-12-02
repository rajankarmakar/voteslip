// Browser OCR engine: a pool of tesseract.js workers (spec §8: min(4, cores-1)).
// Worker, WASM core and the Bangla model are self-hosted under /public/tesseract.
// tesseract.js caches the model in IndexedDB after the first download.
// Runs inside the scan worker (lib/ocr/scan.worker.ts) as well as on a page.

import type { GrayImage, RgbaImage } from "./image";
import type { OcrEngine } from "./pipeline";

// Absolute: a worker started from a blob: URL would resolve "/tesseract" against blob:.
const BASE = new URL("/tesseract", globalThis.location.origin).href;

function toImageData(img: GrayImage | RgbaImage): ImageData {
  if (img.data.length === img.width * img.height * 4) {
    return new ImageData(new Uint8ClampedArray(img.data), img.width, img.height);
  }
  const rgba = new Uint8ClampedArray(img.width * img.height * 4);
  for (let i = 0, j = 0; i < img.data.length; i++, j += 4) {
    rgba[j] = rgba[j + 1] = rgba[j + 2] = img.data[i];
    rgba[j + 3] = 255;
  }
  return new ImageData(rgba, img.width, img.height);
}

/** tesseract.js accepts canvases; OffscreenCanvas → Blob keeps the main thread light. */
async function toBlob(img: GrayImage | RgbaImage): Promise<Blob> {
  const canvas = new OffscreenCanvas(img.width, img.height);
  canvas.getContext("2d")!.putImageData(toImageData(img), 0, 0);
  return canvas.convertToBlob({ type: "image/png" });
}

export async function createBrowserEngine(lang: "ben" | "ben+eng" = "ben", onLoad?: (pct: number) => void) {
  const [T, { simd }] = await Promise.all([import("tesseract.js"), import("wasm-feature-detect")]);
  const size = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));
  // Pick the core ourselves: tesseract.js would choose the relaxed-SIMD build on Chrome,
  // which lacks the float dot product the tessdata_best model needs ("missing function
  // DotProductSSE"). Plain SIMD works everywhere SIMD exists; otherwise the basic build.
  const core = (await simd()) ? "tesseract-core-simd-lstm.wasm.js" : "tesseract-core-lstm.wasm.js";
  const options = {
    workerPath: `${BASE}/worker.min.js`,
    corePath: `${BASE}/core/${core}`,
    langPath: `${BASE}/lang`,
    gzip: false,
    workerBlobURL: false, // load the worker from our origin (CSP worker-src 'self')
    logger: (m: { status: string; progress: number }) => {
      if (m.status.startsWith("loading language")) onLoad?.(Math.round(m.progress * 100));
    },
  };
  // "ben+eng" needs eng.traineddata, which is not self-hosted yet: fall back to "ben".
  const langs = lang === "ben+eng" ? "ben" : lang;

  const boxScheduler = T.createScheduler();
  const workers = await Promise.all(Array.from({ length: size }, () => T.createWorker(langs, T.OEM.LSTM_ONLY, options)));
  for (const w of workers) {
    await w.setParameters({ tessedit_pageseg_mode: T.PSM.SINGLE_BLOCK, preserve_interword_spaces: "1" });
    boxScheduler.addWorker(w);
  }
  // A separate worker for whole pages (cover), with automatic page segmentation.
  const pageWorker = await T.createWorker(langs, T.OEM.LSTM_ONLY, options);
  await pageWorker.setParameters({ tessedit_pageseg_mode: T.PSM.AUTO });

  const engine: OcrEngine & { terminate(): Promise<void>; size: number } = {
    size,
    async recognize(img) {
      const r = await boxScheduler.addJob("recognize", await toBlob(img));
      return { text: r.data.text, confidence: r.data.confidence };
    },
    async recognizePage(img) {
      const r = await pageWorker.recognize(await toBlob(img));
      return { text: r.data.text };
    },
    async terminate() {
      await boxScheduler.terminate();
      await pageWorker.terminate();
    },
  };
  return engine;
}
