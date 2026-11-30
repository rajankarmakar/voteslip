// Self-host third-party browser assets under /public (spec §7: no CDN, strict CSP).
// Runs on `bun install` (postinstall). Output is git-ignored; npm versions follow bun.lock.
//
// The Bangla OCR model is not on npm: it is downloaded once from the official
// tesseract-ocr/tessdata_best repository, pinned to a commit and verified by SHA-256.
import { cp, mkdir, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const nm = join(root, "node_modules");
const pub = join(root, "public");

// ---- pdf.js
const pdfOut = join(pub, "pdfjs");
await rm(pdfOut, { recursive: true, force: true });
await mkdir(pdfOut, { recursive: true });
await cp(join(nm, "pdfjs-dist", "build", "pdf.worker.min.mjs"), join(pdfOut, "pdf.worker.min.mjs"));
await cp(join(nm, "pdfjs-dist", "standard_fonts"), join(pdfOut, "standard_fonts"), { recursive: true });
await cp(join(nm, "pdfjs-dist", "cmaps"), join(pdfOut, "cmaps"), { recursive: true });

// ---- tesseract.js worker + core (LSTM builds, SIMD and non-SIMD; lib/ocr/engine.ts picks one.
//      The relaxed-SIMD build is not shipped: it fails with tessdata_best float models.)
const tOut = join(pub, "tesseract");
const coreOut = join(tOut, "core");
await rm(coreOut, { recursive: true, force: true });
await mkdir(coreOut, { recursive: true });
await cp(join(nm, "tesseract.js", "dist", "worker.min.js"), join(tOut, "worker.min.js"));
for (const v of ["tesseract-core-lstm", "tesseract-core-simd-lstm"]) {
  await cp(join(nm, "tesseract.js-core", v + ".wasm.js"), join(coreOut, v + ".wasm.js")); // WASM embedded
}

// ---- Bangla model (tessdata_best, pinned)
const BEN = {
  url: "https://raw.githubusercontent.com/tesseract-ocr/tessdata_best/9ddc24e750eec0994223a9edc3fcb434a2244f3b/ben.traineddata",
  sha256: "1cd0129288d1f74f6661c35e638e487bd146a66bb732ecd9e011e48dcb0df623",
};
const langDir = join(tOut, "lang");
const benPath = join(langDir, "ben.traineddata");
const sha = (buf: Uint8Array) => createHash("sha256").update(buf).digest("hex");

await mkdir(langDir, { recursive: true });
const have = existsSync(benPath) ? sha(new Uint8Array(await Bun.file(benPath).arrayBuffer())) : null;
if (have !== BEN.sha256) {
  console.log("downloading Bangla OCR model (11 MB, once)…");
  const res = await fetch(BEN.url);
  if (!res.ok) throw new Error(`download failed: ${res.status}`);
  const buf = new Uint8Array(await res.arrayBuffer());
  if (sha(buf) !== BEN.sha256) throw new Error("ben.traineddata checksum mismatch — refusing to use it");
  await Bun.write(benPath, buf);
}

console.log("vendor assets ready: public/pdfjs, public/tesseract");
