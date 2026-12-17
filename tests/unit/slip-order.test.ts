import { describe, expect, test } from "bun:test";
import {
  layoutPart,
  layoutSheets,
  partsFor,
  pileRanges,
  sheetsFor,
  slotPosition,
  voterAt,
  type SlipsPerPage,
} from "@/lib/slips/order";

/** 1-based serials on a sheet (null = empty), slot order: left column top→bottom, then right. */
const serials = (n: number, k: SlipsPerPage, sheet1: number) =>
  layoutSheets(n, k)[sheet1 - 1].map((i) => (i === null ? null : i + 1));

/**
 * What the print shop does: stack all sheets in order, cut the stack once, keep each slot's
 * pile in sheet order, lay the piles one after another (slot 0's pile first). Returns the
 * 0-based voter indexes in that final order, empties dropped.
 */
function cutAndStack(sheets: (number | null)[][], k: number): number[] {
  const out: number[] = [];
  for (let s = 0; s < k; s++) for (const sheet of sheets) if (sheet[s] !== null) out.push(sheet[s]!);
  return out;
}

const range = (from: number, n: number) => Array.from({ length: n }, (_, i) => from + i);

describe("matches the reference PDF (287 voters, 6 per page)", () => {
  // Read off the sample print the order is modelled on: left column top→bottom, then right.
  test("sheet count", () => expect(sheetsFor(287, 6)).toBe(48));
  test.each([
    [1, [1, 49, 97, 145, 193, 241]],
    [2, [2, 50, 98, 146, 194, 242]],
    [3, [3, 51, 99, 147, 195, 243]],
    [17, [17, 65, 113, 161, 209, 257]],
    [30, [30, 78, 126, 174, 222, 270]],
    [47, [47, 95, 143, 191, 239, 287]],
    [48, [48, 96, 144, 192, 240, null]],
  ])("sheet %d", (sheet, expected) => {
    expect(serials(287, 6, sheet)).toEqual(expected);
  });
  test("piles after cutting", () => {
    const piles = pileRanges(287, 6).map((r) => r && [r[0] + 1, r[1] + 1]);
    expect(piles).toEqual([[1, 48], [49, 96], [97, 144], [145, 192], [193, 240], [241, 287]]);
  });
});

describe("cut-and-stack always gives list order", () => {
  for (const k of [4, 6] as const) {
    test(`${k} per page, every list size 0–400 and some large ones`, () => {
      for (const n of [...range(0, 401), 999, 1000, 1001, 2999, 3000, 3001]) {
        const sheets = layoutSheets(n, k);
        expect(sheets.length).toBe(Math.ceil(n / k));
        expect(cutAndStack(sheets, k)).toEqual(range(0, n));
        // every slot of every sheet is a voter or empty; no voter twice
        expect(sheets.flat().filter((x) => x !== null).length).toBe(n);
      }
    });

    test(`${k} per page: empty slots only ever come after the last voter`, () => {
      for (const n of range(1, 200)) {
        const sheets = layoutSheets(n, k);
        // in the final (piled) order, positions s*P+p ≥ n are exactly the empty ones
        const P = sheets.length;
        for (let p = 0; p < P; p++)
          for (let s = 0; s < k; s++) expect(sheets[p][s] === null).toBe(s * P + p >= n);
        expect(sheets.flat().filter((x) => x === null).length).toBe(P * k - n);
      }
    });
  }

  test("4 per page: 287 voters → 72 sheets, sheet 1 holds 1, 73, 145, 217", () => {
    expect(sheetsFor(287, 4)).toBe(72);
    expect(serials(287, 4, 1)).toEqual([1, 73, 145, 217]);
    expect(serials(287, 4, 72)).toEqual([72, 144, 216, null]);
  });

  test("voterAt agrees with layoutSheets", () => {
    const n = 287;
    const sheets = layoutSheets(n, 6);
    sheets.forEach((sheet, p) => sheet.forEach((v, s) => expect(voterAt(n, 6, p, s)).toBe(v)));
  });
});

describe("slot positions: column by column", () => {
  test("6 per page: 2 columns × 3 rows", () => {
    expect([0, 1, 2, 3, 4, 5].map((s) => slotPosition(6, s))).toEqual([
      { col: 0, row: 0 }, { col: 0, row: 1 }, { col: 0, row: 2 },
      { col: 1, row: 0 }, { col: 1, row: 1 }, { col: 1, row: 2 },
    ]);
  });
  test("4 per page: 2 columns × 2 rows", () => {
    expect([0, 1, 2, 3].map((s) => slotPosition(4, s))).toEqual([
      { col: 0, row: 0 }, { col: 0, row: 1 }, { col: 1, row: 0 }, { col: 1, row: 1 },
    ]);
  });
  test("banner design: 3 columns × 2 rows", () => {
    expect([0, 1, 2, 3, 4, 5].map((s) => slotPosition(6, s, 2))).toEqual([
      { col: 0, row: 0 }, { col: 0, row: 1 }, { col: 1, row: 0 },
      { col: 1, row: 1 }, { col: 2, row: 0 }, { col: 2, row: 1 },
    ]);
    expect(() => slotPosition(6, 0, 4)).toThrow();
  });
  test("banner design, 1841 voters: sheet 1 reads 1, 308, 615 over 308, 615… as the sample", () => {
    // 1841 voters → 307 sheets; top row: slots 0, 2, 4; bottom row: slots 1, 3, 5.
    const first = layoutSheets(1841, 6)[0].map((i) => (i ?? -1) + 1);
    expect(first).toEqual([1, 308, 615, 922, 1229, 1536]);
  });
});

describe("parts of 500 sheets", () => {
  test("small list is one part", () => {
    expect(partsFor(287, 6)).toEqual([{ part: 0, start: 0, count: 287, sheets: 48 }]);
    expect(partsFor(0, 6)).toEqual([]);
  });

  test("exactly one full part, then one more voter", () => {
    expect(partsFor(3000, 6)).toEqual([{ part: 0, start: 0, count: 3000, sheets: 500 }]);
    expect(partsFor(3001, 6)).toEqual([
      { part: 0, start: 0, count: 3000, sheets: 500 },
      { part: 1, start: 3000, count: 1, sheets: 1 },
    ]);
    expect(partsFor(2001, 4).map((p) => p.count)).toEqual([2000, 1]);
  });

  test("1,000,000 voters: 334 parts at 6 per page, 500 at 4, all in order", () => {
    for (const [k, nParts] of [[6, 334], [4, 500]] as const) {
      const parts = partsFor(1_000_000, k);
      expect(parts.length).toBe(nParts);
      expect(parts.every((p) => p.sheets <= 500)).toBe(true);
      expect(parts.reduce((a, p) => a + p.count, 0)).toBe(1_000_000);
      parts.forEach((p, i) => i > 0 && expect(p.start).toBe(parts[i - 1].start + parts[i - 1].count));
    }
  });

  test("each part cut on its own, parts laid in order → whole list in order", () => {
    for (const k of [4, 6] as const) {
      for (const n of [1, 2999, 6001, 7500]) {
        const parts = partsFor(n, k, 500);
        const order = parts.flatMap((p) => cutAndStack(layoutPart(p, k), k));
        expect(order).toEqual(range(0, n));
      }
    }
  });
});

describe("rejects bad input", () => {
  test.each([
    () => sheetsFor(-1, 6),
    () => sheetsFor(1.5, 6),
    () => sheetsFor(10, 5 as SlipsPerPage),
    () => slotPosition(6, 6),
    () => voterAt(10, 6, 2, 0),
    () => partsFor(10, 6, 0),
  ])("case %#", (fn) => expect(fn).toThrow());
});
