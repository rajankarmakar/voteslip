// Browser-side image re-encode (spec §7): every poster is decoded and drawn
// onto a fresh canvas, then exported as JPEG. This drops EXIF/GPS and any bytes a
// polyglot file hides after the image data. The server still checks magic bytes.
import { MAX_IMAGE_BYTES, sniff } from "@/lib/files";

/** Inputs larger than this are refused before decoding (phone photos are ~3–12 MB). */
export const MAX_SOURCE_BYTES = 20 * 1024 * 1024;

/** Longest side of a re-encoded poster: sharp on a phone screen, well under MAX_IMAGE_BYTES. */
export const POSTER_MAX_SIDE = 1600;

export type ReencodeError = "unsupported" | "too_large" | "decode_failed";

/** Scale (w, h) down so the longer side is at most `max`; never scales up. */
export function fitWithin(w: number, h: number, max: number): { w: number; h: number } {
  const scale = Math.min(1, max / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * scale)), h: Math.max(1, Math.round(h * scale)) };
}

/** Only JPEG, PNG and WebP by content; SVG, GIF, AVIF, HEIC and anything else are refused. */
export async function checkSource(file: File): Promise<ReencodeError | null> {
  if (file.size > MAX_SOURCE_BYTES) return "too_large";
  const type = sniff(new Uint8Array(await file.slice(0, 16).arrayBuffer()));
  return type === "jpeg" || type === "png" || type === "webp" ? null : "unsupported";
}

function toBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
}

export async function reencodeImage(
  file: File,
  maxSide: number,
): Promise<{ ok: true; blob: Blob } | { ok: false; error: ReencodeError }> {
  const bad = await checkSource(file);
  if (bad) return { ok: false, error: bad };

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    return { ok: false, error: "decode_failed" };
  }
  const { w, h } = fitWithin(bitmap.width, bitmap.height, maxSide);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return { ok: false, error: "decode_failed" };
  ctx.fillStyle = "#fff"; // JPEG has no alpha: transparent areas become white
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();

  for (const q of [0.9, 0.75, 0.6]) {
    const blob = await toBlob(canvas, q);
    if (!blob) break;
    const head = sniff(new Uint8Array(await blob.slice(0, 16).arrayBuffer()));
    if (head === "jpeg" && blob.size <= MAX_IMAGE_BYTES) return { ok: true, blob };
  }
  return { ok: false, error: "too_large" };
}
