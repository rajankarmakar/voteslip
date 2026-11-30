// Review screen data (spec §9 OCR যাচাই, §15 #2, #8).
import { beforeAll, describe, expect, test } from "bun:test";

const ready = !!(process.env.TEST_DATABASE_URL && process.env.R2_BUCKET && process.env.R2_ENDPOINT);

describe.skipIf(!ready)("review", () => {
  const A = "user_review_A";
  const B = "user_review_B";
  let rv: typeof import("@/lib/data/review");
  let ocr: typeof import("@/lib/data/ocr");
  let v: typeof import("@/lib/validation/ocr");
  let docId: string;
  const XSS = "<img src=x onerror=alert(1)>";

  beforeAll(async () => {
    rv = await import("@/lib/data/review");
    ocr = await import("@/lib/data/ocr");
    v = await import("@/lib/validation/ocr");
    const up = await import("@/lib/uploads");
    const tenant = await import("@/lib/db/tenant");
    const s = await import("@/lib/db/schema");
    for (const u of [A, B]) await tenant.withUser(u, (tx) => tx.delete(s.voterDocuments));

    const pdf = new TextEncoder().encode("%PDF-1.4\n%%EOF\n");
    const init = await up.createPdfUpload(A, { contentType: "application/pdf", size: pdf.length, gender: "female" });
    await fetch(init.uploadUrl, { method: "PUT", body: new Blob([pdf]), headers: init.headers });
    await up.completePdfUpload(A, init.documentId);
    docId = init.documentId;

    // 1200 voters over 80 pages (15 per page); every 10th flagged with a reason
    await ocr.startProcessing(A, docId, false);
    for (let p = 0; p < 80; p++) {
      const voters = Array.from({ length: 15 }, (_, i) => {
        const serialNo = p * 15 + i + 1;
        const flagged = serialNo % 10 === 0;
        return {
          serialNo,
          name: serialNo === 1 ? XSS : `নাম ${serialNo}`,
          voterNo: flagged ? "12x" : "123456789012",
          father: null, mother: null, profession: null,
          dob: null, address: null,
          bbox: { x: 0.1, y: 0.1, w: 0.3, h: 0.1 },
          ocrConfidence: 90,
          needsReview: flagged,
          issues: flagged ? ["dob_mixed_digits"] : [],
        };
      });
      expect(await ocr.saveOcrPage(A, v.saveOcrPageSchema.parse({ documentId: docId, pageNo: p + 1, voters }))).toBe(true);
    }
    await ocr.finishProcessing(A, { documentId: docId, pageCount: 80, expectedCount: 1200 });
  }, 60_000);

  test("summary counts", async () => {
    const s = await rv.getReviewSummary(A, docId);
    expect([s?.total, s?.flagged, s?.reviewed, s?.doc.expectedCount]).toEqual([1200, 120, 0, 1200]);
  });

  test("keyset pages of 500, in serial order, with reasons", async () => {
    const p1 = await rv.listVoters(A, docId, 0, false);
    expect(p1?.rows.length).toBe(500);
    expect(p1?.hasMore).toBe(true);
    const p3 = await rv.listVoters(A, docId, 1000, false);
    expect(p3?.rows.map((r) => r.serialNo)).toEqual(Array.from({ length: 200 }, (_, i) => 1001 + i));
    expect(p3?.hasMore).toBe(false);
    const flagged = await rv.listVoters(A, docId, 0, true);
    expect(flagged?.rows.length).toBe(120);
    expect(flagged?.rows[0].reviewReasons).toEqual(["dob_mixed_digits", "voter_no"]);
  });

  test("markup in voter data is stored and returned as plain text (#8)", async () => {
    const p = await rv.listVoters(A, docId, 0, false);
    expect(p?.rows[0].name).toBe(XSS); // React renders this escaped; no dangerouslySetInnerHTML anywhere (lint)
  });

  test("user B sees, edits and confirms nothing (#2)", async () => {
    expect(await rv.getReviewSummary(B, docId)).toBeNull();
    expect(await rv.listVoters(B, docId, 0, false)).toBeNull();
    expect(await rv.reviewPdfUrl(B, docId)).toBeNull();
    expect(await rv.confirmDocument(B, docId)).toBeNull();
    const target = (await rv.listVoters(A, docId, 0, true))!.rows[0];
    const edit = { documentId: docId, voterId: target.id, name: "x", voterNo: "123456789012", father: null, mother: null, profession: null, dob: null, address: null };
    expect(await rv.updateVoter(B, edit)).toBeNull();
  });

  test("a voter id from another document is not editable through this document", async () => {
    const target = (await rv.listVoters(A, docId, 0, true))!.rows[0];
    const edit = { documentId: crypto.randomUUID(), voterId: target.id, name: "x", voterNo: "123456789012", father: null, mother: null, profession: null, dob: null, address: null };
    expect(await rv.updateVoter(A, edit)).toBeNull();
  });

  test("confirm with flags left: rows reviewed, document stays ocr_done", async () => {
    const r = await rv.confirmDocument(A, docId);
    expect(r).toEqual({ flagged: 120, status: "ocr_done" });
    expect((await rv.getReviewSummary(A, docId))?.reviewed).toBe(1080);
  });

  test("fixing every flagged row, then confirming → reviewed", async () => {
    const flagged = (await rv.listVoters(A, docId, 0, true))!.rows;
    for (const r of flagged) {
      const row = await rv.updateVoter(A, {
        documentId: docId, voterId: r.id, name: r.name ?? "নাম", voterNo: "123456789012",
        father: null, mother: null, profession: null, dob: "1980-01-01", address: null,
      });
      expect([row?.needsReview, row?.reviewed, row?.reviewReasons]).toEqual([false, true, []]);
    }
    expect(await rv.confirmDocument(A, docId)).toEqual({ flagged: 0, status: "reviewed" });
    expect((await rv.getReviewSummary(A, docId))?.doc.status).toBe("reviewed");
  }, 60_000);
});
