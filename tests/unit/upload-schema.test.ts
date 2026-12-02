// Spec §15 #5: wrong type, size over limit, extra fields → rejected by Zod.
import { expect, test } from "bun:test";
import { MAX_PDF_BYTES } from "@/lib/files";
import { fileUploadCompleteSchema, fileUploadInitSchema, newListSchema } from "@/lib/validation/upload";

const ok = { kind: "pdf", contentType: "application/pdf", size: 1000 };
const fileId = "7f0c2f4e-5d3a-4c1b-9a8e-1b2c3d4e5f60";

test("accepts a minimal valid upload; the file name loses its path", () => {
  expect(fileUploadInitSchema.parse({ ...ok, fileName: "C:\\x\\..\\list ১.pdf" }).fileName).toBe("list ১.pdf");
});

test("rejects bad uploads", () => {
  for (const bad of [
    { ...ok, contentType: "image/svg+xml" },
    { ...ok, contentType: "application/octet-stream" },
    { ...ok, contentType: "image/jpeg" }, // a pdf is a pdf
    { ...ok, kind: "other" },
    { ...ok, size: MAX_PDF_BYTES + 1 },
    { ...ok, size: 0 },
    { ...ok, size: 1.5 },
    { ...ok, ownerId: "user_someone_else" },
    { ...ok, r2Key: "u/other/pdf/x" },
    { ...ok, sha256: "not-a-hash" },
    { ...ok, gender: "male" }, // list details belong to the list, not the file
  ]) {
    expect(fileUploadInitSchema.safeParse(bad).success).toBe(false);
  }
});

test("a new list: a gallery file id and the list's details, normalised", () => {
  const r = newListSchema.parse({ fileId, gender: "male", areaName: "  তেতুইতলা  ", areaNo: "১২৩", wardNo: 1 });
  expect(r.areaName).toBe("তেতুইতলা");
  expect(r.areaNo).toBe("123");
  for (const bad of [
    { fileId, gender: "other" },
    { fileId, gender: "male", wardNo: 100 },
    { fileId, gender: "male", areaName: "x".repeat(121) },
    { fileId: "u/x/pdf/1", gender: "male" },
    { fileId, gender: "male", r2Key: "u/x" },
  ]) {
    expect(newListSchema.safeParse(bad).success).toBe(false);
  }
});

test("complete requires exactly a uuid", () => {
  expect(fileUploadCompleteSchema.safeParse({ fileId }).success).toBe(true);
  expect(fileUploadCompleteSchema.safeParse({ fileId: "1 or 1=1" }).success).toBe(false);
  expect(fileUploadCompleteSchema.safeParse({ fileId, key: "x" }).success).toBe(false);
});
