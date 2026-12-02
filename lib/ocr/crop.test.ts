import { describe, expect, test } from "bun:test";
import { serialLine } from "./crop";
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
