// Synthetic page: runs everywhere (CI) without real voter data.
import { describe, expect, test } from "bun:test";
import { createCanvas } from "@napi-rs/canvas";
import { cropBox, headerRect } from "./crop";
import { detectGrid } from "./detectGrid";

type Opts = { rows: number; lastRowBoxes?: number; header?: boolean; watermark?: boolean; textRows?: boolean };

/** Draw a 2340x1660 page like the EC lists: separate ruled boxes, Bangla-like text with headlines. */
function page({ rows, lastRowBoxes = 3, header = false, watermark = true, textRows = true }: Opts) {
  const W = 2340, H = 1660;
  const c = createCanvas(W, H);
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, W, H);
  // watermark is printed UNDER the content, as in the real lists
  if (watermark) {
    ctx.save();
    ctx.translate(W / 2, H / 2);
    ctx.rotate(-0.4);
    ctx.fillStyle = "rgb(205,205,205)";
    ctx.fillRect(-900, -60, 1800, 120); // light diagonal band
    ctx.restore();
  }
  ctx.strokeStyle = "#000";
  ctx.lineWidth = 3;
  let top = 90;
  if (header) {
    ctx.strokeRect(185, 90, 1970, 200); // full-width header block, must NOT become a box
    top = 330;
  }
  const boxH = 200, gap = 22;
  for (let r = 0; r < rows; r++) {
    const n = r === rows - 1 ? lastRowBoxes : 3;
    for (let col = 0; col < n; col++) {
      const x = 185 + col * 660, y = top + r * (boxH + gap);
      ctx.strokeRect(x, y, 650, boxH);
      if (textRows) {
        // text lines: words with continuous headlines (মাত্রা) broken by spaces
        ctx.fillStyle = "#000";
        for (let line = 0; line < 6; line++) {
          let wx = x + 12;
          while (wx < x + 620) {
            const ww = 40 + ((wx * 7 + line * 13) % 90);
            ctx.fillRect(wx, y + 20 + line * 28, Math.min(ww, x + 630 - wx), 3);
            ctx.fillRect(wx + 5, y + 23 + line * 28, 4, 14);
            wx += ww + 14;
          }
        }
      }
    }
  }
  return ctx.getImageData(0, 0, W, H);
}

describe("detectGrid (synthetic)", () => {
  test("full page with header: 5 x 3, header ignored, text headlines ignored", () => {
    const r = detectGrid(page({ rows: 5, header: true }));
    expect([r.boxes.length, r.rows, r.cols, r.suspicious]).toEqual([15, 5, 3, null]);
  });

  test("full page without header: 6 x 3", () => {
    const r = detectGrid(page({ rows: 6 }));
    expect([r.boxes.length, r.rows, r.cols, r.suspicious]).toEqual([18, 6, 3, null]);
  });

  test("last page may have a partial last row", () => {
    const r = detectGrid(page({ rows: 3, lastRowBoxes: 1 }));
    expect([r.boxes.length, r.rows, r.suspicious]).toEqual([7, 3, null]);
  });

  test("boxes come in reading order (row by row, left to right)", () => {
    const { boxes } = detectGrid(page({ rows: 2 }));
    const order = boxes.map((b) => [b.y, b.x]);
    expect(order).toEqual(order.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]));
  });

  test("blank page → no boxes", () => {
    const r = detectGrid(page({ rows: 0, watermark: false }));
    expect([r.boxes.length, r.suspicious]).toEqual([0, null]);
  });

  test("crop insets past the border and stretches contrast", () => {
    const img = page({ rows: 1, textRows: false, watermark: false });
    const { boxes } = detectGrid(img);
    const crop = cropBox(img, boxes[0], { inset: 6 });
    expect(crop.width).toBe(boxes[0].w - 12);
    // no border pixels left on the edges
    const edgeDark = [0, crop.width - 1].some((x) => Array.from({ length: crop.height }, (_, y) => crop.data[y * crop.width + x]).some((v) => v < 128));
    expect(edgeDark).toBe(false);
    expect(headerRect(boxes, img.width)).toEqual({ x: 0, y: 0, w: img.width, h: boxes[0].y - 2 });
  });
});

test("last row with 2 boxes, and a single-row page", () => {
  expect(detectGrid(page({ rows: 4, lastRowBoxes: 2 })).boxes.length).toBe(11);
  expect(detectGrid(page({ rows: 1, lastRowBoxes: 1 })).boxes.length).toBe(1);
});

test("a last page may hold any number of voters (1–18), with or without the header", () => {
  for (const header of [false, true]) {
    for (let n = 1; n <= (header ? 15 : 18); n++) {
      const rows = Math.ceil(n / 3);
      const r = detectGrid(page({ rows, lastRowBoxes: n - 3 * (rows - 1), header }));
      expect([header, n, r.boxes.length, r.rows, r.suspicious]).toEqual([header, n, n, rows, null]);
    }
  }
});
