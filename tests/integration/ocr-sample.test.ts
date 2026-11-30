// Real voter list (spec §10 gate, crop part). Path comes from SAMPLE_VOTER_PDF; the file
// is personal data and is never committed. Skipped when not available.
import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { detectGrid } from "@/lib/ocr/detectGrid";
import { cropBox } from "@/lib/ocr/crop";
import { renderPdfPages } from "../helpers/pdf";

const sample = process.env.SAMPLE_VOTER_PDF;

describe.skipIf(!sample || !existsSync(sample))("sample voter list: 193862_com_66_male.pdf", () => {
  test("finds every voter box: 0, 0, 15, 18, 18, 15 = 66", async () => {
    const pages = await renderPdfPages(sample!);
    expect(pages.length).toBe(6);
    const results = pages.map((p) => detectGrid(p));
    expect(results.map((r) => r.boxes.length)).toEqual([0, 0, 15, 18, 18, 15]);
    expect(results.reduce((n, r) => n + r.boxes.length, 0)).toBe(66); // cover page total
    expect(results.every((r) => r.suspicious === null)).toBe(true);
    expect(results.slice(2).every((r) => r.cols === 3)).toBe(true);

    // every crop is a plausible voter box and contains ink
    for (const [i, r] of results.entries()) {
      for (const b of r.boxes) {
        const c = cropBox(pages[i], b);
        expect(c.width).toBeGreaterThan(500);
        expect(c.height).toBeGreaterThan(150);
        expect(c.data.some((v) => v < 100)).toBe(true);
      }
    }
  }, 60_000);
});
