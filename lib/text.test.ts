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
