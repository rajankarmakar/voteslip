// Parser tests use invented names only (no real voter data in the repo).
import { expect, test } from "bun:test";
import { missingSerials, parseExpectedCount, parseMigrated, parseNumber, parseSerial } from "./parse";

const BOX = `০০৭. নাম: রহিম উদ্দিন
ভোটার নং: ১২৩৪৫৬৭৮৯০১২
পিতা: করিম উদ্দিন
মাতা: সালমা খাতুন
পেশা: কৃষক,জন্ম তারিখ:০৫/১১/১৯৮০
ঠিকানা: পূর্বপাড়া, নতুনগ্রাম, সদর,
জেলা শহর`;

test("parseSerial reads the number before নাম, Bangla or Latin digits", () => {
  expect(parseSerial(BOX)).toBe(7);
  expect(parseSerial(BOX.replace("০০৭.", "১২৮৭."))).toBe(1287);
  expect(parseSerial(BOX.replace("০০৭.", "042."))).toBe(42);
  expect(parseSerial(BOX.replace("নাম:", "নাম ঃ"))).toBe(7);
  expect(parseSerial("\n  |০১৫. নাম: ক\n")).toBe(15); // stray table rule, blank first line
});

test("parseSerial: unreadable → null, never a guess", () => {
  expect(parseSerial(BOX.replace("০০৭.", ""))).toBeNull(); // no digits
  expect(parseSerial(BOX.replace("নাম:", "নাস:"))).toBeNull(); // label not found: don't read a voter number
  expect(parseSerial("০০০. নাম: ক")).toBeNull(); // serials start at 1
  expect(parseSerial("")).toBeNull();
  expect(parseSerial("<script>alert(1)</script>")).toBeNull();
});

test("parseExpectedCount reads the cover total", () => {
  expect(parseExpectedCount("ভোটার এলাকার নম্বর ৩৮৬২ মোট পুরুষ ভোটার সংখ্যা ৬৬\n")).toBe(66);
  expect(parseExpectedCount("মোট মহিলা ভোটার সংখ্যা: ১২০৫")).toBe(1205);
  expect(parseExpectedCount("সর্বমোট ভোটার সংখ্যা ১৩৭")).toBeNull(); // the combined total is not this list
});

test("parseExpectedCount: a misread gender word still gives this list's row, never সর্বমোট", () => {
  const cover = `ভোটার এলাকা বদরপুর সর্বমোট ভোটার সংখ্যা ৬০৫
ভোটার এলাকার নম্বর ৩২৪০ মোট প্েরুষ ভোটার সংখ্যা ২৯৯
মোট ০০৬ ভোটার সংখ্যা ০`;
  expect(parseExpectedCount(cover)).toBe(299);
  expect(parseExpectedCount("মোট পুরুষ  ভোটার সংখ্যা :  ২৯৯")).toBe(299);
});

test("parseExpectedCount: labels and values read as two columns give no total, not a stray number", () => {
  // the browser's page OCR of a real cover: the values are lost, only the ward number follows
  const cover = `সর্বমোট ভোটার সংখ্যা

মোট পুরুষ ভোটার সংখ্যা

মোট 00 ভোটার সংখ্যা

মোট 10224 ভোটার সংখ্যা

১`;
  expect(parseExpectedCount(cover)).toBeNull();
});

test("missingSerials", () => {
  expect(missingSerials([1, 2, 4, 6], 6)).toEqual([3, 5]);
  expect(missingSerials([], 0)).toEqual([]);
});

test("parseMigrated: a box holding only its serial and মাইগ্রেট হয়েছে; never a voter's box", () => {
  expect(parseMigrated("০৩৯.\nমাইগ্রেট হয়েছে")).toBe(39);
  expect(parseMigrated("  ১৭৫.\n\nমাইগ্রেট হয়েছে\n")).toBe(175);
  expect(parseMigrated("175. মাইগেট হয়েছে")).toBe(175); // a dropped letter
  expect(parseMigrated(BOX)).toBeNull();
  expect(parseMigrated("০৩৯. নাম: মাইগ্রেট\nভোটার নং: ১২৩")).toBeNull(); // has a name: a voter
  expect(parseMigrated("০৩৯.")).toBeNull();
  expect(parseMigrated("মাইগ্রেট হয়েছে")).toBeNull(); // no serial to check
});

test("parseNumber: the first number of a line, Bangla or Latin", () => {
  expect(parseNumber("২৯৩.\n")).toBe(293);
  expect(parseNumber("  097.")).toBe(97);
  expect(parseNumber("মাইসে্ট হয়েছে")).toBeNull();
  expect(parseNumber("০০০")).toBeNull();
});
