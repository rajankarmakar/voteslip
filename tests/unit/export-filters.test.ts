// Export filters (spec §11 "Export").
import { describe, expect, test } from "bun:test";
import { exportLabel } from "@/lib/slips/label";
import { fmtDhakaDate } from "@/lib/slips/serial";
import { exportFiltersSchema, parseExportFilters } from "@/lib/validation/export";

describe("exportFiltersSchema (form)", () => {
  test("parses the form; needs-review excluded unless ticked", () => {
    expect(exportFiltersSchema.parse({ ward: "০৩", area: " মধ্যপাড়া ", gender: "female", layout: "six_per_page" })).toEqual({
      ward: 3,
      area: "মধ্যপাড়া",
      gender: "female",
      layout: "six_per_page",
      includeReview: false,
    });
    expect(exportFiltersSchema.parse({ ward: "", area: "", layout: "four_per_page", includeReview: "on" })).toMatchObject({
      ward: null,
      area: null,
      gender: "all",
      includeReview: true,
    });
  });
  test("rejects bad values and unknown fields", () => {
    for (const bad of [
      { layout: "handbill" },
      { layout: "four_per_page", ward: "100" },
      { layout: "four_per_page", ward: "1 or 1=1" },
      { layout: "four_per_page", gender: "x" },
      { layout: "four_per_page", area: "ক".repeat(121) },
      { layout: "four_per_page", ownerId: "user_B" },
    ]) {
      expect(exportFiltersSchema.safeParse(bad).success).toBe(false);
    }
  });
});

describe("parseExportFilters (URL)", () => {
  test("bad values fall back to defaults", () => {
    expect(parseExportFilters({ ward: "abc", gender: "x", layout: "nope", includeReview: "yes" }, "six_per_page")).toEqual({
      ward: null,
      area: null,
      gender: "all",
      layout: "six_per_page",
      includeReview: false,
    });
    expect(parseExportFilters({ ward: ["2", "3"], area: "এ", layout: "four_per_page", includeReview: "on" }, "six_per_page")).toEqual({
      ward: 2,
      area: "এ",
      gender: "all",
      layout: "four_per_page",
      includeReview: true,
    });
  });
});

test("exportLabel", () => {
  expect(exportLabel({ ward: 1, area: "তেতুইতলা", gender: "male" }, "bn")).toBe("ওয়ার্ড-০১-তেতুইতলা-পুরুষ");
  expect(exportLabel({ ward: null, area: null, gender: "all" }, "en")).toBe("সব-ওয়ার্ড");
});

test("fmtDhakaDate uses Bangladesh time", () => {
  expect(fmtDhakaDate(new Date("2027-01-11T20:00:00Z"), "bn")).toBe("১২/০১/২০২৭"); // 02:00 on the 12th in Dhaka
});
