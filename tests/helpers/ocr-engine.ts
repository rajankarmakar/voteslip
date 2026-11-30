// Test-only OCR engine: tesseract.js in bun/Node with the same self-hosted model as the browser.
import { createScheduler, createWorker, OEM, PSM } from "tesseract.js";
import { createCanvas } from "@napi-rs/canvas";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { GrayImage, RgbaImage } from "@/lib/ocr/image";
import type { OcrEngine } from "@/lib/ocr/pipeline";

const root = join(import.meta.dir, "..", "..");
export const langPath = join(root, "public", "tesseract", "lang");
export const hasModel = existsSync(join(langPath, "ben.traineddata"));
// bun resolves tesseract's worker from its global cache unless told explicitly.
const workerPath = join(root, "node_modules", "tesseract.js", "src", "worker-script", "node", "index.js");

function png(img: GrayImage | RgbaImage): Buffer {
  const c = createCanvas(img.width, img.height);
  const ctx = c.getContext("2d");
  const id = ctx.createImageData(img.width, img.height);
  if (img.data.length === img.width * img.height * 4) id.data.set(img.data);
  else {
    for (let i = 0, j = 0; i < img.data.length; i++, j += 4) {
      id.data[j] = id.data[j + 1] = id.data[j + 2] = img.data[i];
      id.data[j + 3] = 255;
    }
  }
  ctx.putImageData(id, 0, 0);
  return c.toBuffer("image/png");
}

export async function createNodeEngine(size = 4): Promise<OcrEngine & { terminate(): Promise<void> }> {
  const opts = { langPath, gzip: false, cachePath: join(root, ".cache", "tesseract"), workerPath };
  const scheduler = createScheduler();
  for (let i = 0; i < size; i++) {
    const w = await createWorker("ben", OEM.LSTM_ONLY, opts);
    await w.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK, preserve_interword_spaces: "1" });
    scheduler.addWorker(w);
  }
  const pageWorker = await createWorker("ben", OEM.LSTM_ONLY, opts);
  await pageWorker.setParameters({ tessedit_pageseg_mode: PSM.AUTO });
  return {
    async recognize(img) {
      const r = await scheduler.addJob("recognize", png(img));
      return { text: r.data.text, confidence: r.data.confidence };
    },
    async recognizePage(img) {
      return { text: (await pageWorker.recognize(png(img))).data.text };
    },
    async terminate() {
      await scheduler.terminate();
      await pageWorker.terminate();
    },
  };
}
