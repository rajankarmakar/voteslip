// Self-host third-party browser assets under /public (spec §7: no CDN, strict CSP).
// Runs on `bun install` (postinstall). Output is git-ignored; versions follow bun.lock.
import { cp, mkdir, rm } from "node:fs/promises";
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const pdfjs = join(root, "node_modules", "pdfjs-dist");
const out = join(root, "public", "pdfjs");

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await cp(join(pdfjs, "build", "pdf.worker.min.mjs"), join(out, "pdf.worker.min.mjs"));
await cp(join(pdfjs, "standard_fonts"), join(out, "standard_fonts"), { recursive: true });
await cp(join(pdfjs, "cmaps"), join(out, "cmaps"), { recursive: true });
console.log("copied pdf.js worker, fonts and cmaps to public/pdfjs");
