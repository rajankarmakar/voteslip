import { expect, test } from "bun:test";
import { cleanText, fmtDigits, toAsciiDigits, toBnDigits } from "./text";

test("digit conversion round-trips", () => {
  expect(toBnDigits(1234567890)).toBe("১২৩৪৫৬৭৮৯০");
  expect(toAsciiDigits("১২৩৪৫৬৭৮৯০")).toBe("1234567890");
  expect(toAsciiDigits("ক্রমিক ১২")).toBe("ক্রমিক 12");
  expect(fmtDigits(42, "en")).toBe("42");
  expect(fmtDigits(42, "bn")).toBe("৪২");
});

test("cleanText normalizes NFC, strips control chars, trims", () => {
  const decomposed = "ো".normalize("NFD"); // কো parts
  expect(cleanText(`  ক${decomposed}  `)).toBe(`ক${decomposed}`.normalize("NFC"));
  expect(cleanText("a\u0000b​c\u0007")).toBe("abc");
  expect(cleanText("a   b\t\tc")).toBe("a b c");
  expect(cleanText("line1\nline2")).toBe("line1\nline2");
});

test("fmtNumber groups like bn-BD and converts digits", async () => {
  const { fmtNumber } = await import("./text");
  expect(fmtNumber(1840)).toBe("১,৮৪০");
  expect(fmtNumber(1234567)).toBe("১২,৩৪,৫৬৭");
  expect(fmtNumber(1234567, "en")).toBe("12,34,567");
  expect(fmtNumber(0)).toBe("০");
});
