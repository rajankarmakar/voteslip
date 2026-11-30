// Candidate form + image upload validation (spec §7 "Input validation", "File upload").
import { describe, expect, test } from "bun:test";
import { fitWithin } from "@/lib/reencode";
import { candidateSchema } from "@/lib/validation/candidates";
import { imageUploadInitSchema } from "@/lib/validation/upload";

const base = { position: "চেয়ারম্যান", name: "রাকিব আহমেদ" };

describe("candidateSchema", () => {
  test("normalizes text; empty optionals become null", () => {
    const r = candidateSchema.parse({ ...base, name: "  রাকিব​  আহমেদ ", symbolName: "", slogan: " ", electionDate: "" });
    expect(r).toEqual({ position: "চেয়ারম্যান", name: "রাকিব আহমেদ", symbolName: null, slogan: null, electionDate: null });
  });

  test("position and name are required", () => {
    expect(candidateSchema.safeParse({ ...base, name: "  " }).success).toBe(false);
    expect(candidateSchema.safeParse({ name: "x" }).success).toBe(false);
  });

  test("max lengths match the DB checks", () => {
    expect(candidateSchema.safeParse({ ...base, name: "ক".repeat(120) }).success).toBe(true);
    expect(candidateSchema.safeParse({ ...base, name: "ক".repeat(121) }).success).toBe(false);
    expect(candidateSchema.safeParse({ ...base, position: "ক".repeat(81) }).success).toBe(false);
    expect(candidateSchema.safeParse({ ...base, symbolName: "ক".repeat(61) }).success).toBe(false);
    expect(candidateSchema.safeParse({ ...base, slogan: "ক".repeat(201) }).success).toBe(false);
  });

  test("election date: real calendar dates only, Bangla digits accepted", () => {
    expect(candidateSchema.parse({ ...base, electionDate: "2027-01-15" }).electionDate).toBe("2027-01-15");
    expect(candidateSchema.parse({ ...base, electionDate: "২০২৭-০১-১৫" }).electionDate).toBe("2027-01-15");
    for (const bad of ["2027-02-30", "15/01/2027", "1999-12-31", "2027-1-5", "x"]) {
      expect(candidateSchema.safeParse({ ...base, electionDate: bad }).success).toBe(false);
    }
  });

  test("id must be a uuid; unknown fields (owner, keys) are rejected", () => {
    expect(candidateSchema.safeParse({ ...base, id: "1 or 1=1" }).success).toBe(false);
    expect(candidateSchema.safeParse({ ...base, ownerId: "user_B" }).success).toBe(false);
    expect(candidateSchema.safeParse({ ...base, photoKey: "u/other/photo/x" }).success).toBe(false);
  });

  test("markup is kept as text, not stripped or interpreted", () => {
    expect(candidateSchema.parse({ ...base, name: "<img src=x onerror=alert(1)>" }).name).toBe("<img src=x onerror=alert(1)>");
  });
});

describe("imageUploadInitSchema", () => {
  const ok = { kind: "photo", candidateId: crypto.randomUUID(), contentType: "image/jpeg", size: 1000 };
  test("accepts JPEG/WebP up to 5 MB", () => {
    expect(imageUploadInitSchema.safeParse(ok).success).toBe(true);
    expect(imageUploadInitSchema.safeParse({ ...ok, contentType: "image/webp", size: 5 * 1024 * 1024 }).success).toBe(true);
  });
  test("no SVG, GIF, AVIF, PNG passthrough; no oversize; no unknown kinds or fields", () => {
    for (const contentType of ["image/svg+xml", "image/gif", "image/avif", "image/png", "text/html"]) {
      expect(imageUploadInitSchema.safeParse({ ...ok, contentType }).success).toBe(false);
    }
    expect(imageUploadInitSchema.safeParse({ ...ok, size: 5 * 1024 * 1024 + 1 }).success).toBe(false);
    expect(imageUploadInitSchema.safeParse({ ...ok, kind: "pdf" }).success).toBe(false);
    expect(imageUploadInitSchema.safeParse({ ...ok, key: "u/x/photo/y" }).success).toBe(false);
  });
});

describe("fitWithin", () => {
  test("scales the long side down, keeps aspect, never scales up", () => {
    expect(fitWithin(4000, 3000, 800)).toEqual({ w: 800, h: 600 });
    expect(fitWithin(3000, 4000, 800)).toEqual({ w: 600, h: 800 });
    expect(fitWithin(300, 200, 800)).toEqual({ w: 300, h: 200 });
    expect(fitWithin(10000, 1, 600)).toEqual({ w: 600, h: 1 });
  });
});

test("absent optional candidate fields become null, not empty strings", () => {
  expect(candidateSchema.parse({ position: "x", name: "y" })).toEqual({
    position: "x",
    name: "y",
    symbolName: null,
    slogan: null,
    electionDate: null,
  });
});

test("removeImageSchema: own candidate id + photo|symbol only", async () => {
  const { removeImageSchema } = await import("@/lib/validation/candidates");
  const candidateId = crypto.randomUUID();
  expect(removeImageSchema.safeParse({ candidateId, kind: "photo" }).success).toBe(true);
  expect(removeImageSchema.safeParse({ candidateId, kind: "symbol" }).success).toBe(true);
  expect(removeImageSchema.safeParse({ candidateId, kind: "logo" }).success).toBe(false);
  expect(removeImageSchema.safeParse({ candidateId: "x", kind: "photo" }).success).toBe(false);
  expect(removeImageSchema.safeParse({ candidateId, kind: "photo", key: "u/x/photo/y" }).success).toBe(false);
});
