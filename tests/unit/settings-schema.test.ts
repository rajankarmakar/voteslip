import { expect, test } from "bun:test";
import { DEFAULT_SETTINGS, settingsSchema } from "@/lib/validation/settings";

test("accepts defaults and coerces form strings", () => {
  expect(settingsSchema.parse(DEFAULT_SETTINGS)).toEqual(DEFAULT_SETTINGS);
  const r = settingsSchema.parse({ ...DEFAULT_SETTINGS, retentionDays: "30" });
  expect(r.retentionDays).toBe(30);
});

test("rejects unknown fields (strict), including removed slip settings", () => {
  expect(settingsSchema.safeParse({ ...DEFAULT_SETTINGS, ownerId: "someone_else" }).success).toBe(false);
  expect(settingsSchema.safeParse({ ...DEFAULT_SETTINGS, defaultLayout: "six_per_page" }).success).toBe(false);
});

test("rejects bad enums and ranges", () => {
  for (const bad of [
    { digits: "fr" },
    { ocrLang: "eng" },
    { retentionDays: 0 },
    { retentionDays: 366 },
    { retentionDays: "1.5" },
  ]) {
    expect(settingsSchema.safeParse({ ...DEFAULT_SETTINGS, ...bad }).success).toBe(false);
  }
});
