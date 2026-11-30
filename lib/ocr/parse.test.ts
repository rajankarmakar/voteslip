// Parser tests use invented names only (no real voter data in the repo).
import { describe, expect, test } from "bun:test";
import { checkSequence, missingSerials, parseExpectedCount, parseVoterBox } from "./parse";

const BOX = `০০৭. নাম: রহিম উদ্দিন
ভোটার নং: ১২৩৪৫৬৭৮৯০১২
পিতা: করিম উদ্দিন
মাতা: সালমা খাতুন
পেশা: কৃষক,জন্ম তারিখ:০৫/১১/১৯৮০
ঠিকানা: পূর্বপাড়া, নতুনগ্রাম, সদর,
জেলা শহর`;

describe("parseVoterBox", () => {
  test("parses every field, converts digits, joins a wrapped address", () => {
    expect(parseVoterBox(BOX)).toEqual({
      serialNo: 7,
      name: "রহিম উদ্দিন",
      voterNo: "123456789012",
      father: "করিম উদ্দিন",
      mother: "সালমা খাতুন",
      profession: "কৃষক",
      dob: "1980-11-05",
      address: "পূর্বপাড়া, নতুনগ্রাম, সদর, জেলা শহর",
      issues: [],
    });
  });

  test("tolerates a one-character label misread and ঃ for the colon", () => {
    const r = parseVoterBox(BOX.replace("ঠিকানা:", "ঠিকানো ঃ").replace("জন্ম তারিখ:", "জন্ম তারিথ:"));
    expect(r.address).toBe("পূর্বপাড়া, নতুনগ্রাম, সদর, জেলা শহর");
    expect(r.dob).toBe("1980-11-05");
    expect(r.issues).toEqual([]);
  });

  test("flags a missing label and a bad voter number", () => {
    const r = parseVoterBox(BOX.replace("মাতা: সালমা খাতুন\n", "").replace("১২৩৪৫৬৭৮৯০১২", "১২৩৪"));
    expect(r.mother).toBeNull();
    expect(r.issues).toContain("missing:mother");
    expect(r.issues).toContain("voter_no");
  });

  test("respects configured voter number lengths", () => {
    expect(parseVoterBox(BOX, { voterNoLengths: [13] }).issues).toContain("voter_no");
    expect(parseVoterBox(BOX, { voterNoLengths: [12] }).issues).toEqual([]);
  });

  test("flags impossible dates", () => {
    const r = parseVoterBox(BOX.replace("০৫/১১/১৯৮০", "৩১/০২/১৯৮০"));
    expect(r.dob).toBeNull();
    expect(r.issues).toContain("dob");
  });

  test("flags a Latin digit mixed into a Bangla number (silent misread)", () => {
    const r = parseVoterBox(BOX.replace("০৫/১১/১৯৮০", "2৫/১১/১৯৮০"));
    expect(r.dob).toBe("1980-11-25"); // valid-looking but wrong…
    expect(r.issues).toContain("dob_mixed_digits"); // …so it must be reviewed
  });

  test("markup in OCR text is kept as plain text (escaped later by React)", () => {
    const r = parseVoterBox(BOX.replace("রহিম উদ্দিন", "<img src=x onerror=alert(1)>"));
    expect(r.name).toBe("<img src=x onerror=alert(1)>");
  });

  test("garbage text → everything flagged, nothing thrown", () => {
    const r = parseVoterBox("~~~ ### \n\n ...");
    expect(r.name).toBeNull();
    expect(r.issues.length).toBeGreaterThan(0);
  });
});

test("checkSequence flags breaks in the serial order", () => {
  const vs = [1, 2, 988, 4].map((serialNo) => ({ serialNo, issues: [] as string[] }));
  checkSequence(vs);
  expect(vs.map((v) => v.issues)).toEqual([[], [], ["sequence"], ["sequence"]]);
});

test("parseExpectedCount reads the cover total", () => {
  expect(parseExpectedCount("ভোটার এলাকার নম্বর ৩৮৬২ মোট পুরুষ ভোটার সংখ্যা ৬৬\n")).toBe(66);
  expect(parseExpectedCount("মোট মহিলা ভোটার সংখ্যা: ১২০৫")).toBe(1205);
  expect(parseExpectedCount("সর্বমোট ভোটার সংখ্যা ১৩৭")).toBeNull(); // the combined total is not this list
});

test("missingSerials", () => {
  expect(missingSerials([1, 2, 4, 6], 6)).toEqual([3, 5]);
});

test("a label two edits away is NOT accepted (no false matches)", () => {
  const r = parseVoterBox(BOX.replace("ঠিকানা:", "ঠিকান্য:"));
  expect(r.issues).toContain("missing:address");
});
