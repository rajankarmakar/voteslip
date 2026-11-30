// Slip format (= poster texts) validation (spec §7 "Input validation").
import { describe, expect, test } from "bun:test";
import { DEFAULT_POSTER_TEXTS, POSTER_FIELDS } from "@/lib/poster/fields";
import { formatSchema } from "@/lib/validation/formats";

describe("formatSchema", () => {
  test("normalizes text; empty fields become null; checkbox → boolean", () => {
    const r = formatSchema.parse({ name: " ইউপি  ২০২৭ ", line1: "বিসমিল্লাহির​ রাহমানির রাহিম", badge: " ", isActive: "on" });
    expect(r).toMatchObject({ name: "ইউপি ২০২৭", line1: "বিসমিল্লাহির রাহমানির রাহিম", badge: null, footer: null, isActive: true });
    expect(formatSchema.parse({ name: "x" }).isActive).toBe(false);
  });

  test("the default poster texts are valid as-is", () => {
    expect(formatSchema.parse({ name: "x", ...DEFAULT_POSTER_TEXTS, isActive: "on" })).toMatchObject(DEFAULT_POSTER_TEXTS);
  });

  test("slogan: lines cleaned, CRLF normalised, at most 3 lines", () => {
    expect(formatSchema.parse({ name: "x", slogan: "  ক  খ \r\nগ\r\n\r\n" }).slogan).toBe("ক খ\nগ");
    expect(formatSchema.safeParse({ name: "x", slogan: "১\n২\n৩" }).success).toBe(true);
    expect(formatSchema.safeParse({ name: "x", slogan: "১\n২\n৩\n৪" }).success).toBe(false);
  });

  test("name required; every field's max length matches the DB check", () => {
    expect(formatSchema.safeParse({ name: " " }).success).toBe(false);
    expect(formatSchema.safeParse({ name: "ক".repeat(81) }).success).toBe(false);
    for (const f of POSTER_FIELDS) {
      expect({ [f.key]: formatSchema.safeParse({ name: "x", [f.key]: "ক".repeat(f.max) }).success }).toEqual({ [f.key]: true });
      expect({ [f.key]: formatSchema.safeParse({ name: "x", [f.key]: "ক".repeat(f.max + 1) }).success }).toEqual({ [f.key]: false });
    }
  });

  test("rejects unknown and old fields, bad ids and odd checkbox values", () => {
    expect(formatSchema.safeParse({ name: "x", ownerId: "user_B" }).success).toBe(false);
    expect(formatSchema.safeParse({ name: "x", header1: "old" }).success).toBe(false);
    expect(formatSchema.safeParse({ name: "x", id: "1;drop table" }).success).toBe(false);
    expect(formatSchema.safeParse({ name: "x", isActive: "true" }).success).toBe(false);
  });

  test("markup is kept as text", () => {
    expect(formatSchema.parse({ name: "x", callToAction: "<img src=x onerror=alert(1)>" }).callToAction).toBe("<img src=x onerror=alert(1)>");
  });
});

test("imageColor: black & white by default, 'color' allowed, nothing else", () => {
  expect(formatSchema.parse({ name: "x" }).imageColor).toBe("bw");
  expect(formatSchema.parse({ name: "x", imageColor: "color" }).imageColor).toBe("color");
  expect(formatSchema.safeParse({ name: "x", imageColor: "sepia" }).success).toBe(false);
});
