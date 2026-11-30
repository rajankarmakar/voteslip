import { expect, test } from "bun:test";
import { saveOcrPageSchema } from "@/lib/validation/ocr";

const voter = {
  serialNo: 1,
  name: "রহিম",
  voterNo: "১২৩৪৫৬৭৮৯০১২",
  father: null,
  mother: null,
  profession: null,
  dob: "1980-11-05",
  address: null,
  bbox: { x: 0.1, y: 0.1, w: 0.3, h: 0.1 },
  ocrConfidence: 91.5,
  needsReview: false,
};
const page = { documentId: crypto.randomUUID(), pageNo: 3, voters: [voter] };

test("valid page; voter number converted to ASCII", () => {
  expect(saveOcrPageSchema.parse(page).voters[0].voterNo).toBe("123456789012");
});

test("an unreadable voter number is kept as null instead of rejecting the box", () => {
  expect(saveOcrPageSchema.parse({ ...page, voters: [{ ...voter, voterNo: "12ab" }] }).voters[0].voterNo).toBeNull();
});

test("rejects tampered or malformed input", () => {
  for (const bad of [
    { ...page, ownerId: "user_x" },
    { ...page, voters: [{ ...voter, ownerId: "user_x" }] },
    { ...page, voters: [{ ...voter, bbox: { x: 2, y: 0, w: 1, h: 1 } }] },
    { ...page, voters: [{ ...voter, dob: "31/02/1980" }] },
    { ...page, voters: [{ ...voter, name: "x".repeat(151) }] },
    { ...page, voters: [voter, voter] }, // duplicate serial
    { ...page, voters: Array.from({ length: 61 }, (_, i) => ({ ...voter, serialNo: i + 1 })) },
    { ...page, pageNo: 0 },
  ]) {
    expect(saveOcrPageSchema.safeParse(bad).success).toBe(false);
  }
});
