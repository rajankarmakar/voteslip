import { expect, test } from "bun:test";
import { listDetailsSchema, qrCodeSchema, slipTextSchema } from "@/lib/validation/slip";
import { fileUploadInitSchema, setPosterSchema } from "@/lib/validation/upload";

const form = {
  centerName: "  কেন্দ্র  ",
  areaName: "",
  wardNo: "9",
  slipLine1: "প্রথম\nলাইন",
  slipLine2: "দ্বিতীয়",
  slipFooter: "",
  perPage: "4",
};

test("list details: cleans form strings, one line each, empty → null", () => {
  expect(listDetailsSchema.parse(form)).toEqual({
    centerName: "কেন্দ্র",
    areaName: null,
    wardNo: 9,
    slipLine1: "প্রথম লাইন",
    slipLine2: "দ্বিতীয়",
    slipFooter: "",
    perPage: 4,
  });
  expect(listDetailsSchema.parse({ ...form, wardNo: "" }).wardNo).toBeNull();
});

test("list details: rejects bad per-page, ward, length and unknown fields", () => {
  for (const bad of [{ perPage: "5" }, { wardNo: "100" }, { slipLine1: "ক".repeat(81) }, { posterKey: "u/x/poster/1" }]) {
    expect(listDetailsSchema.safeParse({ ...form, ...bad }).success).toBe(false);
  }
});

test("slip text is strict", () => {
  expect(slipTextSchema.safeParse({ slipLine1: "", slipLine2: "", slipFooter: "", perPage: 6, qrCode: "x" }).success).toBe(false);
});

test("QR code: exactly 16 lowercase hex", () => {
  expect(qrCodeSchema.safeParse("0123456789abcdef").success).toBe(true);
  for (const bad of ["0123456789ABCDEF", "0123456789abcde", "0123456789abcdef0", "../../etc/passwd"]) {
    expect(qrCodeSchema.safeParse(bad).success).toBe(false);
  }
});

test("gallery image upload init: JPEG only, ≤ 5 MB, strict", () => {
  const ok = { kind: "image", contentType: "image/jpeg", size: 1000 };
  expect(fileUploadInitSchema.safeParse(ok).success).toBe(true);
  for (const bad of [{ contentType: "image/svg+xml" }, { contentType: "application/pdf" }, { size: 6 * 1024 * 1024 }, { r2Key: "u/x" }, { documentId: "1" }]) {
    expect(fileUploadInitSchema.safeParse({ ...ok, ...bad }).success).toBe(false);
  }
});

test("set poster: a list id and a gallery image id (or null), strict", () => {
  const documentId = "7f0c2f4e-5d3a-4c1b-9a8e-1b2c3d4e5f60";
  expect(setPosterSchema.safeParse({ documentId, fileId: null }).success).toBe(true);
  expect(setPosterSchema.safeParse({ documentId, fileId: documentId }).success).toBe(true);
  for (const bad of [{ fileId: "u/x/image/1" }, { documentId: "1", fileId: null }, { fileId: null, r2Key: "u/x" }]) {
    expect(setPosterSchema.safeParse({ documentId, ...bad }).success).toBe(false);
  }
});
