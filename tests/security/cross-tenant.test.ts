// Spec §15 #2 in one place: user B uses user A's ids against EVERY data entry point
// (the same functions Server Actions, route handlers and pages call). Each must look
// exactly like "not found", and A's data must be unchanged afterwards.
// Also #8 (markup stays text).
import { beforeAll, describe, expect, test } from "bun:test";

const ready = !!(process.env.TEST_DATABASE_URL && process.env.R2_BUCKET && process.env.R2_ENDPOINT);

describe.skipIf(!ready)("security gate #2: user B with user A's ids", () => {
  const A = "user_gate_A";
  const B = "user_gate_B";
  const XSS = "<img src=x onerror=alert(1)>";
  const ids = {} as { processed: string; uploaded: string };
  let snapshot: () => Promise<unknown>;

  const pdf = new TextEncoder().encode("%PDF-1.4\n%%EOF\n");

  beforeAll(async () => {
    const acc = await import("@/lib/data/account");
    for (const u of [A, B]) await acc.deleteAllUserData(u);
    const up = await import("@/lib/uploads");
    const ocr = await import("@/lib/data/ocr");
    const v = await import("@/lib/validation/ocr");
    const docs = await import("@/lib/data/documents");
    const tenant = await import("@/lib/db/tenant");
    const s = await import("@/lib/db/schema");

    const newDoc = async () => {
      const init = await up.createPdfUpload(A, { contentType: "application/pdf", size: pdf.length, gender: "male", areaName: XSS });
      await fetch(init.uploadUrl, { method: "PUT", body: new Blob([pdf]), headers: init.headers });
      await up.completePdfUpload(A, init.documentId);
      return init.documentId;
    };
    ids.processed = await newDoc();
    ids.uploaded = await newDoc(); // uploaded, not processed yet (OCR entry points)
    await ocr.startProcessing(A, ids.processed, false);
    const voters = [1, 2].map((serialNo) => ({
      serialNo, name: serialNo === 1 ? XSS : "নাম", voterNo: "123456789012", father: null, mother: null, profession: null,
      dob: null, address: XSS, bbox: { x: 0.1, y: 0.1, w: 0.3, h: 0.1 }, ocrConfidence: 90, needsReview: false, issues: [],
    }));
    await ocr.saveOcrPage(A, v.saveOcrPageSchema.parse({ documentId: ids.processed, pageNo: 1, voters }));
    await ocr.finishProcessing(A, { documentId: ids.processed, pageCount: 1, expectedCount: 2 });

    snapshot = async () => ({
      documents: (await docs.listDocuments(A, { q: "", page: 1 })).rows,
      voters: await tenant.withUser(A, (tx) => tx.select().from(s.voters).orderBy(s.voters.serialNo)),
    });
  }, 60_000);

  test("every read, write and delete as B looks like not-found; A unchanged", async () => {
    const before = await snapshot();
    const up = await import("@/lib/uploads");
    const ocr = await import("@/lib/data/ocr");
    const v = await import("@/lib/validation/ocr");
    const docs = await import("@/lib/data/documents");

    // upload + OCR
    expect(await ocr.getProcessContext(B, ids.uploaded)).toBeNull();
    expect(await ocr.startProcessing(B, ids.uploaded, false)).toBeNull();
    expect(
      await ocr.saveOcrPage(B, v.saveOcrPageSchema.parse({ documentId: ids.processed, pageNo: 1, voters: [] })),
    ).toBe(false);
    expect(await ocr.finishProcessing(B, { documentId: ids.processed, pageCount: 1, expectedCount: 1 })).toBeFalsy();
    expect(await up.completePdfUpload(B, ids.uploaded)).toEqual({ ok: false, reason: "not_found" });

    // documents: list, delete one, bulk delete
    expect((await docs.listDocuments(B, { q: "", page: 1 })).rows).toEqual([]);
    expect(await docs.listWards(B)).toEqual([]);
    expect(await docs.deleteDocument(B, ids.processed)).toBe(false);
    expect(await docs.deleteDocuments(B, [ids.processed, ids.uploaded])).toBe(0);

    expect(await snapshot()).toEqual(before);
  });

  test("#8: markup in every user field round-trips verbatim as text", async () => {
    const docs = await import("@/lib/data/documents");
    const tenant = await import("@/lib/db/tenant");
    const s = await import("@/lib/db/schema");
    const rows = (await docs.listDocuments(A, { q: "", page: 1 })).rows;
    expect(rows.map((r) => r.areaName)).toEqual([XSS, XSS]);
    const [first] = await tenant.withUser(A, (tx) => tx.select().from(s.voters).orderBy(s.voters.serialNo));
    expect([first.name, first.address]).toEqual([XSS, XSS]);
  });
});
