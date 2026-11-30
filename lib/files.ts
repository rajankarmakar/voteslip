// File type checks by content (magic bytes), never by name or declared type (spec §7).

export const MAX_PDF_BYTES = 25 * 1024 * 1024;
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

export type SniffedType = "pdf" | "jpeg" | "png" | "webp" | null;

export function sniff(bytes: Uint8Array): SniffedType {
  const b = bytes;
  const ascii = (from: number, to: number) => String.fromCharCode(...b.slice(from, to));
  if (b.length >= 5 && ascii(0, 5) === "%PDF-") return "pdf";
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpeg";
  if (b.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((v, i) => b[i] === v)) return "png";
  if (b.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "webp";
  return null;
}

// Markers that never occur in canvas-encoded JPEG/WebP but make a file a polyglot
// (HTML/SVG/XML/PDF/script hidden after valid image bytes).
const POLYGLOT_MARKERS = ["<script", "<html", "<svg", "<?xml", "<!doctype", "<iframe", "<body", "javascript:", "%pdf-"];

/**
 * Whole-file check for an uploaded candidate image (spec §7, §15 #6). The browser
 * re-encodes images, so a legitimate upload is exactly one clean JPEG or WebP:
 * right magic bytes, proper end (JPEG EOI / RIFF size), nothing appended, no markup.
 */
export function isCleanImage(b: Uint8Array, type: "jpeg" | "webp"): boolean {
  if (sniff(b) !== type) return false;
  if (type === "jpeg") {
    if (b[b.length - 2] !== 0xff || b[b.length - 1] !== 0xd9) return false; // ends at EOI
  } else {
    const riffSize = b[4] | (b[5] << 8) | (b[6] << 16) | (b[7] << 24);
    if (riffSize + 8 !== b.length) return false; // nothing after the RIFF chunk
  }
  // latin1 keeps a 1:1 byte→char mapping, so markers are found anywhere in the file.
  const text = Buffer.from(b.buffer, b.byteOffset, b.byteLength).toString("latin1").toLowerCase();
  return !POLYGLOT_MARKERS.some((m) => text.includes(m));
}
