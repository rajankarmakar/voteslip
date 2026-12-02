import { expect, test } from "bun:test";
import { fmtBytes } from "@/lib/text";
import { parseMediaFilters } from "@/lib/validation/media";

test("parses kind, search and order", () => {
  expect(parseMediaFilters({ t: "image", q: "  পোস্টার ", sort: "used" })).toEqual({ t: "image", q: "পোস্টার", sort: "used" });
  expect(parseMediaFilters({})).toEqual({ t: undefined, q: "", sort: "new" });
});

test("bad values fall back to all files, newest first", () => {
  expect(parseMediaFilters({ t: "video", sort: "id; drop", q: ["a", "b"] })).toEqual({ t: undefined, q: "a", sort: "new" });
  expect(parseMediaFilters({ q: "x".repeat(500) }).q.length).toBe(80);
});

test("fmtBytes: KB below 1 MB, one decimal MB above, Bangla digits", () => {
  expect(fmtBytes(null)).toBeNull();
  expect(fmtBytes(10, "en")).toBe("1 KB");
  expect(fmtBytes(634_880, "en")).toBe("620 KB");
  expect(fmtBytes(8_283_750, "bn")).toBe("৭.৯ MB");
});
