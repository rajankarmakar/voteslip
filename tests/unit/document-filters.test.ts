import { expect, test } from "bun:test";
import { parseListFilters } from "@/lib/validation/documents";

test("parses valid filters, Bangla ward digits", () => {
  expect(
    parseListFilters({ q: " তেতুই ", ward: "০১", gender: "female", st: "making", since: "7d", sort: "voters", dir: "asc" }),
  ).toEqual({ q: "তেতুই", ward: 1, gender: "female", st: "making", since: "7d", sort: "voters", dir: "asc" });
});

test("bad values fall back to 'all', newest first, instead of erroring", () => {
  expect(parseListFilters({ ward: "999", gender: "x", st: "stale", since: "1y", sort: "id; drop", dir: "up" })).toEqual({
    q: "",
    ward: undefined,
    gender: undefined,
    st: undefined,
    since: undefined,
    sort: "date",
    dir: "desc",
  });
  expect(parseListFilters({ q: ["a", "b"] }).q).toBe("a");
  expect(parseListFilters({ q: "x".repeat(500) }).q.length).toBe(80);
});

test("documentIdsSchema: 1–500 uuids only", async () => {
  const { documentIdsSchema } = await import("@/lib/validation/documents");
  const id = () => crypto.randomUUID();
  expect(documentIdsSchema.safeParse([id(), id()]).success).toBe(true);
  expect(documentIdsSchema.safeParse([]).success).toBe(false);
  expect(documentIdsSchema.safeParse(Array.from({ length: 501 }, id)).success).toBe(false);
  expect(documentIdsSchema.safeParse([id(), "1 or 1=1"]).success).toBe(false);
  expect(documentIdsSchema.safeParse(id()).success).toBe(false); // not an array
});
