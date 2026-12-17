// Cut-and-stack slip order. Pure functions: no database, no I/O.
//
// A printed sheet holds k slips (k = 6: 2 columns × 3 rows; k = 4: 2 × 2; the banner design:
// 3 columns × 2 rows). Slots are numbered
// column by column: down the left column, then down the right one (slot 0 = top left).
// The whole stack of P sheets is cut at once, so each slot becomes one pile. For the piles,
// laid one after another (pile of slot 0 first), to run in list order, slot s of sheet p must
// hold voter s × P + p (0-based), with P = ceil(n / k).
// Example, 287 voters at 6 per page: 48 sheets; sheet 1 holds 1, 49, 97, 145, 193, 241.
//
// A big list is split into parts of PART_PAGES sheets (one cut each); every part follows the
// rule on its own and the parts follow each other, so the whole list stays in order.
// Empty slots only ever hold positions after the last voter, so the order never breaks.

export const SLIPS_PER_PAGE = [4, 6] as const;
export type SlipsPerPage = (typeof SLIPS_PER_PAGE)[number];

/** Sheets per part: a stack that one guillotine cut can take. */
export const PART_PAGES = 500;

/** Rows on a sheet; there are always 2 columns. */
export const rowsOf = (perPage: SlipsPerPage): number => perPage / 2;

export function isSlipsPerPage(v: unknown): v is SlipsPerPage {
  return v === 4 || v === 6;
}

function assertCount(n: number) {
  if (!Number.isSafeInteger(n) || n < 0) throw new Error(`invalid voter count: ${n}`);
}

function assertPerPage(k: number): asserts k is SlipsPerPage {
  if (!isSlipsPerPage(k)) throw new Error(`invalid slips per page: ${k}`);
}

/**
 * Where slot `slot` sits on the sheet: column from the left, row from the top. Slots run down
 * each column first. `rows` defaults to the 2-column sheet; the banner design (lib/pdf/banner)
 * puts its 6 slips in 3 columns × 2 rows, so it passes 2.
 */
export function slotPosition(perPage: SlipsPerPage, slot: number, rows = rowsOf(perPage)): { col: number; row: number } {
  assertPerPage(perPage);
  if (!Number.isInteger(slot) || slot < 0 || slot >= perPage) throw new Error(`invalid slot: ${slot}`);
  if (!Number.isInteger(rows) || rows < 1 || perPage % rows !== 0) throw new Error(`invalid rows: ${rows}`);
  return { col: Math.floor(slot / rows), row: slot % rows };
}

/** Sheets needed for `count` voters (P). */
export function sheetsFor(count: number, perPage: SlipsPerPage): number {
  assertCount(count);
  assertPerPage(perPage);
  return Math.ceil(count / perPage);
}

/**
 * The voter on `sheet` (0-based) in `slot`, as a 0-based index into the `count` voters,
 * or null for an empty slot.
 */
export function voterAt(count: number, perPage: SlipsPerPage, sheet: number, slot: number): number | null {
  const sheets = sheetsFor(count, perPage);
  if (!Number.isInteger(sheet) || sheet < 0 || sheet >= sheets) throw new Error(`invalid sheet: ${sheet}`);
  slotPosition(perPage, slot); // validates slot
  const i = slot * sheets + sheet;
  return i < count ? i : null;
}

/** Every sheet of `count` voters: sheets[p][s] = 0-based voter index or null. */
export function layoutSheets(count: number, perPage: SlipsPerPage): (number | null)[][] {
  const sheets = sheetsFor(count, perPage);
  const out: (number | null)[][] = [];
  for (let p = 0; p < sheets; p++) {
    const row: (number | null)[] = [];
    for (let s = 0; s < perPage; s++) {
      const i = s * sheets + p;
      row.push(i < count ? i : null);
    }
    out.push(row);
  }
  return out;
}

/** The voters each pile holds after cutting, as [first, last] 0-based indexes (null: empty pile). */
export function pileRanges(count: number, perPage: SlipsPerPage): ([number, number] | null)[] {
  const sheets = sheetsFor(count, perPage);
  return Array.from({ length: perPage }, (_, s) => {
    const first = s * sheets;
    if (first >= count) return null;
    return [first, Math.min(count, first + sheets) - 1] as [number, number];
  });
}

export type Part = {
  /** 0-based part number. */
  part: number;
  /** 0-based index of the part's first voter in the whole list. */
  start: number;
  /** Voters in this part. */
  count: number;
  /** Sheets in this part. */
  sheets: number;
};

/** Split a list of `total` voters into parts of at most PART_PAGES sheets. */
export function partsFor(total: number, perPage: SlipsPerPage, partPages = PART_PAGES): Part[] {
  assertCount(total);
  assertPerPage(perPage);
  if (!Number.isInteger(partPages) || partPages < 1) throw new Error(`invalid part size: ${partPages}`);
  const perPart = partPages * perPage;
  const parts: Part[] = [];
  for (let start = 0, part = 0; start < total; start += perPart, part++) {
    const count = Math.min(perPart, total - start);
    parts.push({ part, start, count, sheets: sheetsFor(count, perPage) });
  }
  return parts;
}

/** One part's sheets with voter indexes into the whole list (not into the part). */
export function layoutPart(part: Part, perPage: SlipsPerPage): (number | null)[][] {
  return layoutSheets(part.count, perPage).map((sheet) => sheet.map((i) => (i === null ? null : part.start + i)));
}
