import { expect, test } from "bun:test";
import { voterEditSchema } from "@/lib/validation/review";
import { reviewReasonLabel } from "@/lib/labels";

const ok = {
  documentId: crypto.randomUUID(),
  voterId: crypto.randomUUID(),
  name: " রহিম  উদ্দিন ",
  voterNo: "১২৩৪ ৫৬৭৮-৯০১২",
  father: "",
  mother: "সালমা",
  profession: "কৃষক",
  dob: "1980-11-05",
  address: "পূর্বপাড়া",
};

test("normalizes a correction: trims, Bangla digits → ASCII, empty → null", () => {
  const r = voterEditSchema.parse(ok);
  expect(r.name).toBe("রহিম উদ্দিন");
  expect(r.voterNo).toBe("123456789012");
  expect(r.father).toBeNull();
  expect(voterEditSchema.parse({ ...ok, dob: "" }).dob).toBeNull();
});

test("name and a valid voter number are required to confirm a row", () => {
  for (const bad of [
    { ...ok, name: "   " },
    { ...ok, voterNo: "" },
    { ...ok, voterNo: "১২৩৪" },
    { ...ok, voterNo: "12345678901234567890" },
    { ...ok, dob: "31/02/1980" },
    { ...ok, address: "x".repeat(401) },
    { ...ok, ownerId: "user_x" },
    { ...ok, reviewed: true },
  ]) {
    expect(voterEditSchema.safeParse(bad).success).toBe(false);
  }
});

test("reason labels", () => {
  expect(reviewReasonLabel("dob_mixed_digits")).toBe("জন্ম তারিখ সন্দেহজনক");
  expect(reviewReasonLabel("missing:mother,address")).toBe("মাতা, ঠিকানা পাওয়া যায়নি");
  expect(reviewReasonLabel("something_new")).toBe("something_new");
});
