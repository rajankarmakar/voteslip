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

// Full scan on the real sample: render → detect → OCR each box → keep its serial only (spec §10 gate).
import { runScan, type PageResult } from "@/lib/ocr/pipeline";
import { verifyList } from "@/lib/ocr/verify";
import { createNodeEngine, hasModel } from "../helpers/ocr-engine";

describe.skipIf(!sample || !existsSync(sample) || !hasModel)("sample voter list: full scan", () => {
  test("66 of 66 boxes, every printed serial read and in order, cover total 66 → passes the check", async () => {
    const pages = await renderPdfPages(sample!);
    const engine = await createNodeEngine(4);
    const results: PageResult[] = [];
    try {
      const summary = await runScan({
        source: { numPages: pages.length, render: async (n) => pages[n - 1] },
        engine,
        onPage: (p) => {
          results.push(p);
        },
      });
      const boxes = results.flatMap((p) => p.voters);
      expect(summary.expectedCount).toBe(66);
      expect(summary.found).toBe(66);
      expect(summary.migrated).toBe(0);
      expect(summary.suspiciousPages).toEqual([]);
      expect(boxes.map((b) => b.serialNo)).toEqual(Array.from({ length: 66 }, (_, i) => i + 1));
      expect(boxes.map((b) => b.readSerial)).toEqual(Array.from({ length: 66 }, (_, i) => i + 1));
      expect(summary.misread).toBe(0);
      // nothing but positions and serials comes out of the scan
      expect(Object.keys(boxes[0]).sort()).toEqual(["bbox", "migrated", "pageNo", "readSerial", "serialNo"]);
      expect(verifyList(boxes, { expectedCount: summary.expectedCount, suspiciousPages: summary.suspiciousPages }).ok).toBe(true);
    } finally {
      await engine.terminate();
    }
  }, 180_000);
});
