// OCR save path: status flow, tenancy, untrusted input (spec §7, §10 step 11, §15 #2).
import { beforeAll, describe, expect, test } from "bun:test";

const ready = !!(process.env.TEST_DATABASE_URL && process.env.R2_BUCKET && process.env.R2_ENDPOINT);

describe.skipIf(!ready)("OCR save", () => {
  const A = "user_ocr_A";
  const B = "user_ocr_B";
  let ocr: typeof import("@/lib/data/ocr");
  let up: typeof import("@/lib/uploads");
  let tenant: typeof import("@/lib/db/tenant");
  let s: typeof import("@/lib/db/schema");
  let v: typeof import("@/lib/validation/ocr");
  let docId: string;

  const voter = (serialNo: number, extra: Record<string, unknown> = {}) => ({
    serialNo,
    name: `নাম ${serialNo}`,
    voterNo: "১২৩৪৫৬৭৮৯০১২",
    father: null,
    mother: null,
    profession: null,
    dob: "1980-01-01",
    address: null,
    bbox: { x: 0.1, y: 0.1, w: 0.3, h: 0.1 },
    ocrConfidence: 90,
    needsReview: false,
    ...extra,
  });
  const page = (pageNo: number, serials: number[], extra = {}) =>
    v.saveOcrPageSchema.parse({ documentId: docId, pageNo, voters: serials.map((n) => voter(n, extra)) });
  const rows = (user: string) =>
    tenant.withUser(user, async (tx) => {
      const { eq, asc } = await import("drizzle-orm");
      return tx.select().from(s.voters).where(eq(s.voters.documentId, docId)).orderBy(asc(s.voters.serialNo));
    });
  const status = async () =>
    tenant.withUser(A, async (tx) => {
      const { eq } = await import("drizzle-orm");
      return (await tx.select().from(s.voterDocuments).where(eq(s.voterDocuments.id, docId)))[0];
    });

  beforeAll(async () => {
    ocr = await import("@/lib/data/ocr");
    up = await import("@/lib/uploads");
    tenant = await import("@/lib/db/tenant");
    s = await import("@/lib/db/schema");
    v = await import("@/lib/validation/ocr");
    for (const u of [A, B]) await tenant.withUser(u, (tx) => tx.delete(s.voterDocuments));
    const pdf = new TextEncoder().encode("%PDF-1.4\n%%EOF\n");
    const init = await up.createPdfUpload(A, { contentType: "application/pdf", size: pdf.length, gender: "male" });
    await fetch(init.uploadUrl, { method: "PUT", body: new Blob([pdf]), headers: init.headers });
    await up.completePdfUpload(A, init.documentId);
    docId = init.documentId;
  });

  test("context hides the storage key; other users get nothing (#2)", async () => {
    const ctx = await ocr.getProcessContext(A, docId);
    expect(ctx?.doc.id).toBe(docId);
    expect(JSON.stringify(ctx)).not.toContain("u/" + A);
    expect(await ocr.getProcessContext(B, docId)).toBeNull();
    expect(await ocr.startProcessing(B, docId, false)).toBeNull();
  });

  test("saving requires 'processing' status", async () => {
    expect(await ocr.saveOcrPage(A, page(3, [1, 2]))).toBe(false);
    const start = await ocr.startProcessing(A, docId, false);
    expect(start?.pdfUrl).toContain("X-Amz-Signature=");
    expect((await status()).status).toBe("processing");
  });

  test("saves a page; B cannot save into A's document", async () => {
    expect(await ocr.saveOcrPage(A, page(3, [1, 2, 3]))).toBe(true);
    expect(await ocr.saveOcrPage(B, page(3, [1, 2, 3]))).toBe(false);
    expect((await rows(A)).map((r) => r.serialNo)).toEqual([1, 2, 3]);
    expect(await rows(B)).toEqual([]);
  });

  test("re-saving a page replaces it (resume / retry is idempotent)", async () => {
    expect(await ocr.saveOcrPage(A, page(3, [1, 2, 3], { name: "নতুন" }))).toBe(true);
    const r = await rows(A);
    expect(r.length).toBe(3);
    expect(r.every((x) => x.name === "নতুন")).toBe(true);
  });

  test("unreadable voter number is stored as null and forced to needs_review", async () => {
    expect(await ocr.saveOcrPage(A, page(4, [4], { voterNo: "12x", needsReview: false }))).toBe(true);
    const r = (await rows(A)).find((x) => x.serialNo === 4)!;
    expect(r.voterNo).toBeNull();
    expect(r.needsReview).toBe(true);
  });

  test("context reports saved pages for resume", async () => {
    const ctx = await ocr.getProcessContext(A, docId);
    expect(ctx?.savedPages.sort()).toEqual([3, 4]);
    expect(ctx?.lastSerial).toBe(4);
  });

  test("finish sets ocr_done, page and expected counts", async () => {
    const r = await ocr.finishProcessing(A, { documentId: docId, pageCount: 6, expectedCount: 5 });
    expect(r).toEqual({ found: 4, flagged: 1, serials: [1, 2, 3, 4] });
    const d = await status();
    expect([d.status, d.pageCount, d.expectedCount]).toEqual(["ocr_done", 6, 5]);
    expect(await ocr.saveOcrPage(A, page(5, [5]))).toBe(false); // no longer processing
  });

  test("restart deletes previous results", async () => {
    await ocr.startProcessing(A, docId, true);
    expect(await rows(A)).toEqual([]);
  });
});
