import { describe, expect, test } from "bun:test";
import { describeProblems, verifyList, type ScannedRow } from "./verify";

/** n boxes, 18 per page, every serial read correctly. */
const list = (n: number): ScannedRow[] =>
  Array.from({ length: n }, (_, i) => ({ serialNo: i + 1, readSerial: i + 1, pageNo: 3 + Math.floor(i / 18) }));
const ok = { expectedCount: 66, suspiciousPages: [] as number[] };

describe("verifyList", () => {
  test("a clean list passes", () => {
    expect(verifyList(list(66), ok)).toEqual({ ok: true, problems: [], misreads: 0 });
  });

  test("one misread serial with good neighbours is tolerated and counted", () => {
    const rows = list(66);
    rows[10].readSerial = 17; // OCR read ১৭ for ১১
    rows[40].readSerial = null; // unreadable
    expect(verifyList(rows, ok)).toEqual({ ok: true, problems: [], misreads: 1 });
  });

  test("a missing box shifts every following box: fails, pointing at the first", () => {
    // box 20 not detected: positions 20.. now read 21..
    const rows = list(66).filter((r) => r.serialNo !== 20).map((r, i) => ({ ...r, serialNo: i + 1 }));
    const v = verifyList(rows, ok);
    expect(v.ok).toBe(false);
    expect(v.problems).toContainEqual({ code: "count", expected: 66, found: 65 });
    expect(v.problems).toContainEqual({ code: "order", pageNo: 4, serialNo: 20, readSerial: 21 });
    expect(v.problems.filter((p) => p.code === "order").length).toBe(1);
  });

  test("a box found twice shifts the rest the other way: fails", () => {
    const base = list(66);
    const rows = [...base.slice(0, 30), base[29], ...base.slice(30)].map((r, i) => ({ ...r, serialNo: i + 1 }));
    const v = verifyList(rows, { ...ok, expectedCount: null });
    expect(v.ok).toBe(false);
    expect(v.problems.some((p) => p.code === "order")).toBe(true);
  });

  test("two boxes swapped: fails", () => {
    const rows = list(66);
    rows[5].readSerial = 7;
    rows[6].readSerial = 6;
    expect(verifyList(rows, ok).problems).toEqual([{ code: "order", pageNo: 3, serialNo: 6, readSerial: 7 }]);
  });

  test("the last box disagreeing is never written off as a misread", () => {
    const rows = list(66);
    rows[65].readSerial = 67;
    expect(verifyList(rows, ok).ok).toBe(false);
  });

  test("cover total: must match when read; unread, the last box's serial must be read", () => {
    expect(verifyList(list(66), { ...ok, expectedCount: null })).toEqual({ ok: true, problems: [], misreads: 0 });
    const lastUnread = list(66);
    lastUnread[65].readSerial = null;
    expect(verifyList(lastUnread, { ...ok, expectedCount: null }).problems).toEqual([{ code: "count_unknown" }]);
    expect(verifyList(lastUnread, ok)).toEqual({ ok: true, problems: [], misreads: 0 });
    expect(verifyList(list(66), { ...ok, expectedCount: 67 }).problems).toEqual([{ code: "count", expected: 67, found: 66 }]);
  });

  test("bad page layout, too few readable serials, nothing found", () => {
    expect(verifyList(list(66), { ...ok, suspiciousPages: [4, 4, 3] }).problems).toEqual([{ code: "page_layout", pages: [3, 4] }]);
    const rows = list(66).map((r, i) => ({ ...r, readSerial: i % 3 === 0 ? r.readSerial : null }));
    expect(verifyList(rows, ok).problems).toEqual([{ code: "unreadable", readable: 22, found: 66 }]);
    expect(verifyList([], ok)).toEqual({ ok: false, problems: [{ code: "empty" }], misreads: 0 });
  });

  test("মাইগ্রেট হয়েছে boxes keep the order but are not voters: 308 boxes, 2 migrated = 306", () => {
    const rows = list(308);
    rows[38].migrated = true;
    rows[174].migrated = true;
    expect(verifyList(rows, { ...ok, expectedCount: 306 })).toEqual({ ok: true, problems: [], misreads: 0 });
    expect(verifyList(rows, { ...ok, expectedCount: 308 }).problems).toEqual([{ code: "count", expected: 308, found: 306 }]);
    expect(verifyList(list(3).map((r) => ({ ...r, migrated: true })), { ...ok, expectedCount: 0 }).problems).toEqual([{ code: "empty" }]);
  });

  test("positions that are not 1..n are rejected", () => {
    const rows = list(5);
    rows[2].serialNo = 9;
    expect(verifyList(rows, { expectedCount: 5, suspiciousPages: [] }).problems.map((p) => p.code)).toContain("serials");
  });
});

test("describeProblems: one Bangla line each, Bangla digits", () => {
  const text = describeProblems([
    { code: "count", expected: 66, found: 65 },
    { code: "order", pageNo: 4, serialNo: 20, readSerial: 21 },
  ]);
  expect(text.split("\n")).toEqual([
    "তালিকায় ৬৬ জন ভোটার, কিন্তু ৬৫টি বক্স পাওয়া গেছে।",
    "পাতা ৪: ২০ নম্বর জায়গায় ক্রমিক ২১ পাওয়া গেছে — বক্স বাদ পড়েছে বা ক্রম ভুল।",
  ]);
});
