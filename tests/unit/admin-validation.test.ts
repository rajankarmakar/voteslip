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
