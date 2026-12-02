// Scan save path: status flow, tenancy, untrusted input, the server's order check
// (spec §7, §10 step 11, §15 #2). Voter rows hold box positions and serials only.
import { beforeAll, describe, expect, test } from "bun:test";

const ready = !!(process.env.TEST_DATABASE_URL && process.env.R2_BUCKET && process.env.R2_ENDPOINT);

describe.skipIf(!ready)("box scan save", () => {
  const A = "user_ocr_A";
  const B = "user_ocr_B";
  let ocr: typeof import("@/lib/data/ocr");
  let up: typeof import("@/lib/uploads");
  let tenant: typeof import("@/lib/db/tenant");
  let s: typeof import("@/lib/db/schema");
  let v: typeof import("@/lib/validation/ocr");
  let docId: string;

  const box = (serialNo: number, readSerial: number | null = serialNo) => ({
    serialNo,
    readSerial,
    bbox: { x: 0.1, y: 0.1, w: 0.3, h: 0.1 },
  });
  const page = (pageNo: number, serials: number[], read?: (n: number) => number | null) =>
    v.saveOcrPageSchema.parse({ documentId: docId, pageNo, voters: serials.map((n) => box(n, read ? read(n) : n)) });
  const rows = (user: string) =>
    tenant.withUser(user, async (tx) => {
      const { eq, asc } = await import("drizzle-orm");
      return tx.select().from(s.voters).where(eq(s.voters.documentId, docId)).orderBy(asc(s.voters.serialNo));
    });
  const doc = async () =>
    tenant.withUser(A, async (tx) => {
      const { eq } = await import("drizzle-orm");
      return (await tx.select().from(s.voterDocuments).where(eq(s.voterDocuments.id, docId)))[0];
    });
  const finish = (expectedCount: number | null, suspiciousPages: number[] = []) =>
    ocr.finishProcessing(A, { documentId: docId, pageCount: 6, expectedCount, suspiciousPages });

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
    expect(await ocr.startProcessing(B, docId, true)).toBeNull();
  });

  test("saving requires 'processing' status", async () => {
    expect(await ocr.saveOcrPage(A, page(3, [1, 2]))).toBe(false);
    const start = await ocr.startProcessing(A, docId, true);
    expect(start?.pdfUrl).toContain("X-Amz-Signature=");
    expect((await doc()).status).toBe("processing");
  });

  test("saves positions and serials only; B cannot save into A's document", async () => {
    expect(await ocr.saveOcrPage(A, page(3, [1, 2, 3]))).toBe(true);
    expect(await ocr.saveOcrPage(B, page(3, [1, 2, 3]))).toBe(false);
    const r = await rows(A);
    expect(r.map((x) => [x.serialNo, x.readSerial, x.pageNo])).toEqual([[1, 1, 3], [2, 2, 3], [3, 3, 3]]);
    expect(Object.keys(r[0]).sort()).toEqual(["bbox", "documentId", "id", "ownerId", "pageNo", "readSerial", "serialNo"]);
    expect(await rows(B)).toEqual([]);
  });

  test("any voter text is refused by validation (it is never accepted or stored)", () => {
    const bad = { documentId: docId, pageNo: 3, voters: [{ ...box(1), name: "নাম" }] };
    expect(v.saveOcrPageSchema.safeParse(bad).success).toBe(false);
  });

  test("re-saving a page replaces it (retry is idempotent)", async () => {
    expect(await ocr.saveOcrPage(A, page(3, [1, 2, 3], () => null))).toBe(true);
    const r = await rows(A);
    expect(r.length).toBe(3);
    expect(r.every((x) => x.readSerial === null)).toBe(true);
    expect(await ocr.saveOcrPage(A, page(3, [1, 2, 3]))).toBe(true);
  });

  test("finish: clean scan matching the cover total → ocr_done (ready)", async () => {
    expect(await ocr.saveOcrPage(A, page(4, [4, 5]))).toBe(true);
    const r = await finish(5);
    expect(r).toEqual({ passed: true, found: 5, expected: 5, misreads: 0, problem: null });
    const d = await doc();
    expect([d.status, d.pageCount, d.expectedCount, d.problem]).toEqual(["ocr_done", 6, 5, null]);
    expect(await ocr.saveOcrPage(A, page(5, [6]))).toBe(false); // no longer processing
  });

  test("finish: total mismatch or broken order → failed, with the reason; never ready", async () => {
    await ocr.startProcessing(A, docId, true);
    expect(await rows(A)).toEqual([]); // restart deletes previous results
    // box 3 missed: positions 3, 4 hold serials 4, 5
    await ocr.saveOcrPage(A, page(3, [1, 2, 3, 4], (n) => (n >= 3 ? n + 1 : n)));
    const r = await finish(5);
    expect(r?.passed).toBe(false);
    expect(r?.problem).toContain("৫ জন ভোটার, কিন্তু ৪টি বক্স");
    expect(r?.problem).toContain("৩ নম্বর জায়গায় ক্রমিক ৪");
    const d = await doc();
    expect([d.status, d.problem]).toEqual(["failed", r!.problem]);
  });

  test("a failed list can be scanned again; the problem is cleared on start", async () => {
    await ocr.startProcessing(A, docId, true);
    expect((await doc()).problem).toBeNull();
    await ocr.saveOcrPage(A, page(3, [1, 2, 3]));
    expect((await finish(3, [3]))?.problem).toContain("বক্সের সারি ঠিকমতো বোঝা যায়নি"); // a bad page layout fails it
  });
});
