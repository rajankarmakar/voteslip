// Spec §15 #2 in one place: user B uses user A's ids against EVERY data entry point
// (the same functions Server Actions, route handlers and pages call). Each must look
// exactly like "not found", and A's data must be unchanged afterwards.
// Also #8 (markup stays text).
import { beforeAll, describe, expect, test } from "bun:test";
import { parseListFilters } from "@/lib/validation/documents";
import { uploadedList } from "../helpers/lists";

const ready = !!(process.env.TEST_DATABASE_URL && process.env.R2_BUCKET && process.env.R2_ENDPOINT);

describe.skipIf(!ready)("security gate #2: user B with user A's ids", () => {
  const A = "user_gate_A";
  const B = "user_gate_B";
  const XSS = "<img src=x onerror=alert(1)>";
  const ids = {} as { processed: string; uploaded: string; file: string };
  let snapshot: () => Promise<unknown>;

  const pdf = new TextEncoder().encode("%PDF-1.4\n%%EOF\n");

  beforeAll(async () => {
    const acc = await import("@/lib/data/account");
    for (const u of [A, B]) await acc.deleteAllUserData(u);
    const ocr = await import("@/lib/data/ocr");
    const v = await import("@/lib/validation/ocr");
    const lists = await import("@/lib/data/lists");
    const tenant = await import("@/lib/db/tenant");
    const s = await import("@/lib/db/schema");

    const newDoc = async () => {
      const r = await uploadedList(A, pdf, { gender: "male", areaName: XSS });
      ids.file = r.fileId;
      return r.documentId;
    };
    ids.processed = await newDoc();
    ids.uploaded = await newDoc(); // uploaded, not processed yet (OCR entry points)
    await ocr.startProcessing(A, ids.processed, false);
    const voters = [1, 2].map((serialNo) => ({
      serialNo, readSerial: serialNo, bbox: { x: 0.1, y: 0.1, w: 0.3, h: 0.1 },
    }));
    await ocr.saveOcrPage(A, v.saveOcrPageSchema.parse({ documentId: ids.processed, pageNo: 1, voters }));
    await ocr.finishProcessing(A, { documentId: ids.processed, pageCount: 1, expectedCount: 2, suspiciousPages: [] });

    snapshot = async () => ({
      documents: (await lists.listSavedLists(A, { page: 1, size: 20 }, parseListFilters({}))).rows,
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
    expect(await ocr.finishProcessing(B, { documentId: ids.processed, pageCount: 1, expectedCount: 1, suspiciousPages: [] })).toBeFalsy();
    expect(await up.completeFileUpload(B, ids.file)).toEqual({ ok: false, reason: "not_found" });
    expect(await up.createList(B, { fileId: ids.file, gender: "male" })).toBeNull();
    expect(await up.setListPoster(B, ids.processed, null)).toBe(false);

    // documents: list, delete one, bulk delete
    const lists = await import("@/lib/data/lists");
    expect((await lists.listSavedLists(B, { page: 1, size: 20 }, parseListFilters({}))).rows).toEqual([]);
    expect(await docs.listWards(B)).toEqual([]);
    expect(await docs.deleteDocument(B, ids.processed)).toBe(false);
    expect(await docs.deleteDocuments(B, [ids.processed, ids.uploaded])).toBe(0);

    expect(await snapshot()).toEqual(before);
  });

  test("#8: markup in every user field round-trips verbatim as text", async () => {
    const lists = await import("@/lib/data/lists");
    const rows = (await lists.listSavedLists(A, { page: 1, size: 20 }, parseListFilters({}))).rows;
    expect(rows.map((r) => r.areaName)).toEqual([XSS, XSS]);
  });
});
