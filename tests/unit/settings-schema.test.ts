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

test("profile: trimmed, empty becomes null, phone with Bangla digits and dashes", async () => {
  const { profileSchema } = await import("@/lib/validation/settings");
  expect(profileSchema.parse({ fullName: "  রহিম  ", phone: "০১৭১২-৩৪৫ ৬৭৮", address: "" })).toEqual({ fullName: "রহিম", phone: "01712345678", address: null });
  expect(profileSchema.parse({})).toEqual({ fullName: null, phone: null, address: null });
  expect(profileSchema.parse({ phone: "+8801712345678" }).phone).toBe("+8801712345678");
  expect(profileSchema.safeParse({ phone: "abc123" }).success).toBe(false);
  expect(profileSchema.safeParse({ phone: "123" }).success).toBe(false);
  expect(profileSchema.safeParse({ fullName: "x".repeat(101) }).success).toBe(false);
  expect(profileSchema.safeParse({ email: "a@b.c" }).success).toBe(false); // the email is Clerk's
});
