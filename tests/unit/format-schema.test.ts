// Slip format validation (spec §7 "Input validation").
import { describe, expect, test } from "bun:test";
import { formatSchema } from "@/lib/validation/formats";

describe("formatSchema", () => {
  test("normalizes text; empty fields become null; checkbox → boolean", () => {
    const r = formatSchema.parse({ name: " ইউপি  ২০২৭ ", header1: "বিসমিল্লাহির​ রহমানির রাহিম", body1: " ", isActive: "on" });
    expect(r).toEqual({
      name: "ইউপি ২০২৭",
      header1: "বিসমিল্লাহির রহমানির রাহিম",
      header2: null,
      body1: null,
      body2: null,
      body3: null,
      footer1: null,
      footer2: null,
      isActive: true,
    });
    expect(formatSchema.parse({ name: "x" }).isActive).toBe(false); // unticked checkbox is absent
  });

  test("name required; max lengths match the DB checks", () => {
    expect(formatSchema.safeParse({ name: " " }).success).toBe(false);
    expect(formatSchema.safeParse({ name: "ক".repeat(81) }).success).toBe(false);
    expect(formatSchema.safeParse({ name: "x", header1: "ক".repeat(200) }).success).toBe(true);
    expect(formatSchema.safeParse({ name: "x", header1: "ক".repeat(201) }).success).toBe(false);
    expect(formatSchema.safeParse({ name: "x", body3: "ক".repeat(300) }).success).toBe(true);
    expect(formatSchema.safeParse({ name: "x", body3: "ক".repeat(301) }).success).toBe(false);
    expect(formatSchema.safeParse({ name: "x", footer2: "ক".repeat(201) }).success).toBe(false);
  });

  test("rejects unknown fields, bad ids and odd checkbox values", () => {
    expect(formatSchema.safeParse({ name: "x", ownerId: "user_B" }).success).toBe(false);
    expect(formatSchema.safeParse({ name: "x", id: "1;drop table" }).success).toBe(false);
    expect(formatSchema.safeParse({ name: "x", isActive: "true" }).success).toBe(false);
  });

  test("markup is kept as text", () => {
    expect(formatSchema.parse({ name: "x", body2: "<img src=x onerror=alert(1)>" }).body2).toBe("<img src=x onerror=alert(1)>");
  });
});
