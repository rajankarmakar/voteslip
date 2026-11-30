// Crop one voter box for OCR (spec §10 step 5): inset past the ruling lines,
// grayscale, and stretch contrast so faint text and the watermark separate.

import type { GrayImage, Rect, RgbaImage } from "./image";

export type CropOptions = {
  /** Pixels removed on each side so the box border is not read as text. */
  inset?: number;
  /** Percentiles used for the contrast stretch. */
  lowPct?: number;
  highPct?: number;
};

export function insetRect(r: Rect, inset: number): Rect {
  return { x: r.x + inset, y: r.y + inset, w: Math.max(1, r.w - 2 * inset), h: Math.max(1, r.h - 2 * inset) };
}

export function cropBox(img: RgbaImage, box: Rect, { inset = 4, lowPct = 0.01, highPct = 0.99 }: CropOptions = {}): GrayImage {
  const r = insetRect(box, inset);
  const x0 = Math.max(0, r.x);
  const y0 = Math.max(0, r.y);
  const w = Math.min(img.width - x0, r.w);
  const h = Math.min(img.height - y0, r.h);
  const out = new Uint8Array(w * h);

  for (let y = 0; y < h; y++) {
    const src = ((y0 + y) * img.width + x0) * 4;
    for (let x = 0; x < w; x++) {
      const i = src + x * 4;
      out[y * w + x] = (img.data[i] * 299 + img.data[i + 1] * 587 + img.data[i + 2] * 114) / 1000;
    }
  }

  // contrast stretch between the low/high percentiles
  const hist = new Uint32Array(256);
  for (const v of out) hist[v]++;
  const pick = (p: number) => {
    let acc = 0;
    const target = out.length * p;
    for (let v = 0; v < 256; v++) if ((acc += hist[v]) >= target) return v;
    return 255;
  };
  const lo = pick(lowPct);
  const hi = pick(highPct);
  if (hi > lo) {
    const scale = 255 / (hi - lo);
    for (let i = 0; i < out.length; i++) out[i] = Math.max(0, Math.min(255, Math.round((out[i] - lo) * scale)));
  }
  return { width: w, height: h, data: out };
}

/** Area above the first row of boxes: holds the district/upazila/union/area header (spec §10 step 6). */
export function headerRect(boxes: Rect[], pageWidth: number): Rect | null {
  if (!boxes.length) return null;
  const top = Math.min(...boxes.map((b) => b.y));
  return top > 10 ? { x: 0, y: 0, w: pageWidth, h: top - 2 } : null;
}

/** Gray -> RGBA (for drawing a crop onto a canvas or handing it to Tesseract). */
export function grayToRgba(g: GrayImage): Uint8ClampedArray {
  const out = new Uint8ClampedArray(g.width * g.height * 4);
  for (let i = 0, j = 0; i < g.data.length; i++, j += 4) {
    out[j] = out[j + 1] = out[j + 2] = g.data[i];
    out[j + 3] = 255;
  }
  return out;
}
