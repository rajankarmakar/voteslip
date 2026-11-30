import { expect, test } from "bun:test";
import { DEFAULT_SETTINGS, settingsSchema } from "@/lib/validation/settings";

test("accepts defaults and coerces form strings", () => {
  expect(settingsSchema.parse(DEFAULT_SETTINGS)).toEqual(DEFAULT_SETTINGS);
  const r = settingsSchema.parse({ ...DEFAULT_SETTINGS, serialStart: "25", retentionDays: "30" });
  expect(r.serialStart).toBe(25);
  expect(r.retentionDays).toBe(30);
});

test("rejects unknown fields (strict)", () => {
  expect(settingsSchema.safeParse({ ...DEFAULT_SETTINGS, ownerId: "someone_else" }).success).toBe(false);
});

test("rejects bad enums and ranges", () => {
  for (const bad of [
    { digits: "fr" },
    { paper: "Letter" },
    { defaultLayout: "handbill" },
    { serialMode: "random" },
    { serialStart: 0 },
    { serialStart: 1_000_000 },
    { retentionDays: 0 },
    { retentionDays: 366 },
    { retentionDays: "1.5" },
  ]) {
    expect(settingsSchema.safeParse({ ...DEFAULT_SETTINGS, ...bad }).success).toBe(false);
  }
});
