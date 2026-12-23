// lib/validation/admin: what the admin's user page may send.
import { describe, expect, test } from "bun:test";
import { activateSchema, suspendSchema, targetSchema } from "@/lib/validation/admin";

const ok = { userId: "user_2abcDEF", plan: "6m", method: "bkash", amountBdt: "500" };

describe("activateSchema", () => {
  test("amount in Bangla digits, with commas or ৳; empty optional fields become null", () => {
    expect(activateSchema.parse({ ...ok, amountBdt: "৳ ১,২০০", reference: "  ", note: "" })).toEqual({
      userId: "user_2abcDEF",
      plan: "6m",
      method: "bkash",
      amountBdt: 1200,
      reference: null,
      note: null,
    });
    expect(activateSchema.parse({ ...ok, amountBdt: 0 }).amountBdt).toBe(0);
  });

  test("refuses bad amounts, plans, methods, ids and extra fields", () => {
    for (const bad of [
      { ...ok, amountBdt: "-5" },
      { ...ok, amountBdt: "5.5" },
      { ...ok, amountBdt: "" },
      { ...ok, amountBdt: "2000000" },
      { ...ok, plan: "3m" },
      { ...ok, method: "card" },
      { ...ok, userId: "user/../x" },
      { ...ok, reference: "x".repeat(65) },
      { ...ok, createdBy: "someone" },
    ])
      expect(activateSchema.safeParse(bad).success).toBe(false);
  });
});

describe("suspendSchema / targetSchema", () => {
  test("a reason is required", () => {
    expect(suspendSchema.parse({ userId: "user_1", reason: "  পেমেন্ট  ফেরত " })).toEqual({ userId: "user_1", reason: "পেমেন্ট ফেরত" });
    expect(suspendSchema.safeParse({ userId: "user_1", reason: "   " }).success).toBe(false);
    expect(targetSchema.safeParse({ userId: "" }).success).toBe(false);
  });
});

describe("appSettingsSchema", () => {
  test("prices in Bangla digits; +88 and dashes dropped from numbers; empty is not set", async () => {
    const { appSettingsSchema } = await import("@/lib/validation/admin");
    expect(
      appSettingsSchema.parse({ price6mBdt: "৳ ১,৫০০", price12mBdt: "", bkashNumber: "+৮৮০১৭১২-৩৪৫৬৭৮", contactPhone: "০১৮ ১১১ ২২২ ৩৩", paymentNote: "  " }),
    ).toEqual({ price6mBdt: 1500, price12mBdt: null, bkashNumber: "01712345678", contactPhone: "01811122233", paymentNote: null });
  });

  test("refuses a bKash number that isn't 01[3-9] + 8 digits, and bad prices", async () => {
    const { appSettingsSchema } = await import("@/lib/validation/admin");
    for (const bad of [{ bkashNumber: "01212345678" }, { bkashNumber: "0171234567" }, { price6mBdt: "12.5" }, { price12mBdt: "-1" }, { paymentNote: "x".repeat(501) }, { extra: 1 }])
      expect(appSettingsSchema.safeParse(bad).success).toBe(false);
  });
});
