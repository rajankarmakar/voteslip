import { expect, test } from "bun:test";
import { finishOcrSchema, saveOcrPageSchema } from "@/lib/validation/ocr";

const box = { serialNo: 1, readSerial: 1, bbox: { x: 0.1, y: 0.1, w: 0.3, h: 0.1 } };
const page = { documentId: crypto.randomUUID(), pageNo: 3, voters: [box] };

test("valid page; an unreadable serial is null", () => {
  expect(saveOcrPageSchema.parse(page).voters[0]).toEqual({ ...box, migrated: false });
  expect(saveOcrPageSchema.parse({ ...page, voters: [{ ...box, migrated: true }] }).voters[0].migrated).toBe(true);
  expect(saveOcrPageSchema.parse({ ...page, voters: [{ ...box, readSerial: null }] }).voters[0].readSerial).toBeNull();
});

test("no voter text is accepted at all", () => {
  for (const field of ["name", "voterNo", "father", "mother", "profession", "dob", "address", "text"]) {
    expect(saveOcrPageSchema.safeParse({ ...page, voters: [{ ...box, [field]: "x" }] }).success).toBe(false);
  }
});

test("rejects tampered or malformed input", () => {
  for (const bad of [
    { ...page, ownerId: "user_x" },
    { ...page, voters: [{ ...box, ownerId: "user_x" }] },
    { ...page, voters: [{ ...box, bbox: { x: 2, y: 0, w: 1, h: 1 } }] },
    { ...page, voters: [{ ...box, bbox: { x: 0.9, y: 0, w: 0.2, h: 0.1 } }] }, // past the right edge
    { ...page, voters: [{ ...box, bbox: { x: 0.1, y: 0.1, w: 0, h: 0.1 } }] }, // empty
    { ...page, voters: [{ ...box, serialNo: 0 }] },
    { ...page, voters: [{ ...box, readSerial: 1.5 }] },
    { ...page, voters: [box, box] }, // duplicate serial
    { ...page, voters: Array.from({ length: 61 }, (_, i) => ({ ...box, serialNo: i + 1 })) },
    { ...page, pageNo: 0 },
  ]) {
    expect(saveOcrPageSchema.safeParse(bad).success).toBe(false);
  }
});

test("finish needs the suspicious-page list", () => {
  const ok = { documentId: crypto.randomUUID(), pageCount: 6, expectedCount: 66, suspiciousPages: [] };
  expect(finishOcrSchema.safeParse(ok).success).toBe(true);
  expect(finishOcrSchema.safeParse({ ...ok, suspiciousPages: undefined }).success).toBe(false);
  expect(finishOcrSchema.safeParse({ ...ok, expectedCount: null }).success).toBe(true);
});
