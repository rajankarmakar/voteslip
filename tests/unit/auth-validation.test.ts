import { describe, expect, test } from "bun:test";
import { cleanCode, isUsername, passwordStrength } from "@/lib/validation/auth";

describe("isUsername", () => {
  test("accepts lowercase letters, digits and _ (4–32)", () => {
    expect(isUsername("rahim_07")).toBe(true);
    expect(isUsername("abcd")).toBe(true);
    expect(isUsername("a".repeat(32))).toBe(true);
  });
  test("rejects short, long, uppercase, spaces and other characters", () => {
    for (const v of ["abc", "a".repeat(33), "Rahim", "rahim 07", "rahim-07", "রহিম", "rahim@x", ""]) {
      expect(isUsername(v)).toBe(false);
    }
  });
});

describe("passwordStrength", () => {
  test("empty and short", () => {
    expect(passwordStrength("")).toBe(0);
    expect(passwordStrength("abc1!")).toBe(1);
  });
  test("long enough, then a digit, a symbol and length add a bar each", () => {
    expect(passwordStrength("abcdefgh")).toBe(2);
    expect(passwordStrength("abcdefg1")).toBe(3);
    expect(passwordStrength("abcdef1!")).toBe(4);
    expect(passwordStrength("abcdefghijkl")).toBe(3);
    expect(passwordStrength("abcdefghij1!xyz")).toBe(4);
  });
});

describe("cleanCode", () => {
  test("keeps six digits, converts Bangla digits, drops spaces", () => {
    expect(cleanCode(" 482 913 ")).toBe("482913");
    expect(cleanCode("৪৮২৯১৩")).toBe("482913");
    expect(cleanCode("12345678")).toBe("123456");
  });
});
