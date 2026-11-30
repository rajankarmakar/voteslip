import { expect, test } from "bun:test";
import { parseDocumentFilters } from "@/lib/validation/documents";

test("parses valid filters, Bangla ward digits", () => {
  expect(parseDocumentFilters({ q: " তেতুই ", ward: "০১", gender: "female", status: "reviewed", page: "2" })).toEqual({
    q: "তেতুই",
    ward: 1,
    gender: "female",
    status: "reviewed",
    page: 2,
  });
});

test("bad values fall back to 'all' instead of erroring", () => {
  expect(parseDocumentFilters({ ward: "999", gender: "x", status: "deleted", page: "-3" })).toEqual({
    q: "",
    ward: undefined,
    gender: undefined,
    status: undefined,
    page: 1,
  });
  expect(parseDocumentFilters({ q: ["a", "b"] }).q).toBe("a");
  expect(parseDocumentFilters({ q: "x".repeat(500) }).q.length).toBe(80);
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
