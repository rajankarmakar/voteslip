import { describe, expect, test } from "bun:test";
import { holdsNoVoter, serialLine, textRows } from "./crop";
import type { GrayImage } from "./image";

/** A white crop with dark bands at the given [y0, y1) rows. */
function crop(height: number, bands: [number, number][], width = 100): GrayImage {
  const data = new Uint8Array(width * height).fill(255);
  for (const [a, b] of bands) data.fill(0, a * width, b * width);
  return { width, height, data };
}

describe("serialLine", () => {
  test("the first line of text, padded, full width", () => {
    const s = serialLine(crop(200, [[10, 30], [45, 60]]))!;
    expect(s.width).toBe(100);
    expect(s.height).toBe(20 + 16); // rows 2..38
    expect(s.data[0]).toBe(255); // padding above
    expect(s.data[8 * 100]).toBe(0); // the line itself
  });

  test("a thin speck above the first line is skipped", () => {
    expect(serialLine(crop(200, [[2, 4], [20, 40]]))!.height).toBe(20 + 16);
  });

  test("no line, or one too tall to be a single line → null", () => {
    expect(serialLine(crop(200, []))).toBeNull();
    expect(serialLine(crop(200, [[10, 120]]))).toBeNull();
  });

  test("padding stops at the crop's edges", () => {
    expect(serialLine(crop(50, [[0, 20]]))!.height).toBe(28);
  });
});

describe("holdsNoVoter", () => {
  // row bands measured on real 209-px-high boxes
  const voter = crop(209, [[7, 27], [33, 55], [58, 82], [92, 111], [113, 171]]);
  const migrated = crop(209, [[82, 102], [103, 131]]);

  test("a voter's box: text from the top, five rows", () => {
    expect(textRows(voter)).toHaveLength(5);
    expect(holdsNoVoter(voter)).toBe(false);
  });

  test("a মাইগ্রেট হয়েছে box: serial and note in the middle, top third empty", () => {
    expect(textRows(migrated)).toEqual([[82, 102], [103, 131]]);
    expect(holdsNoVoter(migrated)).toBe(true);
  });

  test("a blank box, or a voter's box with only its top rows inked, is not one", () => {
    expect(holdsNoVoter(crop(209, []))).toBe(false);
    expect(holdsNoVoter(crop(209, [[7, 27], [33, 55]]))).toBe(false);
  });
});
