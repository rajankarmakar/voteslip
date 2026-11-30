// Company profile + press filter validation, logo upload schema (spec §7 input validation).
import { describe, expect, test } from "bun:test";
import { companySchema, mobileSchema } from "@/lib/validation/company";
import { parsePressFilters } from "@/lib/validation/press";
import { imageUploadInitSchema } from "@/lib/validation/upload";

describe("mobileSchema", () => {
  test("normalizes Bangladeshi numbers to 01XXXXXXXXX", () => {
    for (const input of ["01712345678", "০১৭১২৩৪৫৬৭৮", "+8801712345678", "8801712345678", "017-1234 5678", " 01712345678 "]) {
      expect(mobileSchema.parse(input)).toBe("01712345678");
    }
    expect(mobileSchema.parse("")).toBeNull();
    expect(mobileSchema.parse(undefined)).toBeNull();
  });
  test("rejects non-mobile numbers", () => {
    for (const bad of ["0171234567", "017123456789", "01212345678", "1712345678", "+1 555 0100", "abc", "01712345678;"]) {
      expect(mobileSchema.safeParse(bad).success).toBe(false);
    }
  });
});

describe("companySchema", () => {
  test("normalizes text, empty → null, lengths match the DB", () => {
    expect(companySchema.parse({ name: "  আমার​ প্রেস ", address: "", mobile: "" })).toEqual({ name: "আমার প্রেস", address: null, mobile: null });
    expect(companySchema.safeParse({ name: "ক".repeat(121) }).success).toBe(false);
    expect(companySchema.safeParse({ address: "ক".repeat(301) }).success).toBe(false);
  });
  test("strict: no owner or logo key from the client", () => {
    expect(companySchema.safeParse({ name: "x", ownerId: "user_B" }).success).toBe(false);
    expect(companySchema.safeParse({ name: "x", logoKey: "u/other/logo/x" }).success).toBe(false);
  });
});

describe("imageUploadInitSchema: logo", () => {
  const file = { contentType: "image/jpeg", size: 1000 };
  test("logo has no candidate; photo/symbol need one", () => {
    expect(imageUploadInitSchema.safeParse({ kind: "logo", ...file }).success).toBe(true);
    expect(imageUploadInitSchema.safeParse({ kind: "logo", candidateId: crypto.randomUUID(), ...file }).success).toBe(false);
    expect(imageUploadInitSchema.safeParse({ kind: "photo", ...file }).success).toBe(false);
    expect(imageUploadInitSchema.safeParse({ kind: "logo", ...file, contentType: "image/svg+xml" }).success).toBe(false);
  });
});

describe("parsePressFilters", () => {
  const defaults = { layout: "six_per_page" as const, paper: "A4" as const };
  test("valid values, Bangla ward digits", () => {
    expect(parsePressFilters({ ward: "০৩", layout: "four_per_page", paper: "A3" }, defaults)).toEqual({ ward: 3, layout: "four_per_page", paper: "A3" });
  });
  test("bad values fall back to defaults", () => {
    expect(parsePressFilters({ ward: "1; drop", layout: "handbill", paper: "Letter" }, defaults)).toEqual({ ward: null, ...defaults });
    expect(parsePressFilters({ ward: "100" }, defaults).ward).toBeNull();
  });
});
