// Spec §15 #5: wrong type, size over limit, extra fields → rejected by Zod.
import { expect, test } from "bun:test";
import { MAX_PDF_BYTES } from "@/lib/files";
import { pdfUploadInitSchema, uploadCompleteSchema } from "@/lib/validation/upload";

const ok = { contentType: "application/pdf", size: 1000, gender: "male" };

test("accepts a minimal valid request and normalizes text", () => {
  const r = pdfUploadInitSchema.parse({ ...ok, areaName: "  তেতুইতলা  ", areaNo: "১২৩", wardNo: 1 });
  expect(r.areaName).toBe("তেতুইতলা");
  expect(r.areaNo).toBe("123");
});

test("rejects bad requests", () => {
  for (const bad of [
    { ...ok, contentType: "image/svg+xml" },
    { ...ok, contentType: "application/octet-stream" },
    { ...ok, size: MAX_PDF_BYTES + 1 },
    { ...ok, size: 0 },
    { ...ok, size: 1.5 },
    { ...ok, gender: "other" },
    { ...ok, wardNo: 100 },
    { ...ok, areaName: "x".repeat(121) },
    { ...ok, ownerId: "user_someone_else" },
    { ...ok, r2Key: "u/other/pdf/x" },
    { ...ok, sha256: "not-a-hash" },
  ]) {
    expect(pdfUploadInitSchema.safeParse(bad).success).toBe(false);
  }
});

test("complete requires exactly a uuid", () => {
  expect(uploadCompleteSchema.safeParse({ documentId: crypto.randomUUID() }).success).toBe(true);
  expect(uploadCompleteSchema.safeParse({ documentId: "1 or 1=1" }).success).toBe(false);
  expect(uploadCompleteSchema.safeParse({ documentId: crypto.randomUUID(), key: "x" }).success).toBe(false);
});
