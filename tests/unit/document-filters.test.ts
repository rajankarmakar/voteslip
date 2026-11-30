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
