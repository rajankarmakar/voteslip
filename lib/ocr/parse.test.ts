// Parser tests use invented names only (no real voter data in the repo).
import { expect, test } from "bun:test";
import { missingSerials, parseExpectedCount, parseSerial } from "./parse";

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

test("missingSerials", () => {
  expect(missingSerials([1, 2, 4, 6], 6)).toEqual([3, 5]);
  expect(missingSerials([], 0)).toEqual([]);
});
