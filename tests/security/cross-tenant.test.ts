// Spec §15 #2 in one place: user B uses user A's ids against EVERY data entry point
// (the same functions Server Actions, route handlers and pages call). Each must look
// exactly like "not found", and A's data must be unchanged afterwards.
// Also #7 (no presign for another user's key) and #8 (markup stays text).
import { beforeAll, describe, expect, test } from "bun:test";

const ready = !!(process.env.TEST_DATABASE_URL && process.env.R2_BUCKET && process.env.R2_ENDPOINT);

describe.skipIf(!ready)("security gate #2: user B with user A's ids", () => {
  const A = "user_gate_A";
  const B = "user_gate_B";
  const XSS = "<img src=x onerror=alert(1)>";
  const ids = {} as { processed: string; uploaded: string; voter: string; candidate: string; format: string; export: string; pendingImage: string };
  let snapshot: () => Promise<unknown>;

  const pdf = new TextEncoder().encode("%PDF-1.4\n%%EOF\n");
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Array(40).fill(0), 0xff, 0xd9]);
  const filters = { ward: null, area: null, gender: "all" as const, includeReview: true };

  beforeAll(async () => {
    const acc = await import("@/lib/data/account");
    for (const u of [A, B]) await acc.deleteAllUserData(u);
    const up = await import("@/lib/uploads");
    const ocr = await import("@/lib/data/ocr");
    const v = await import("@/lib/validation/ocr");
    const cd = await import("@/lib/data/candidates");
    const fm = await import("@/lib/data/formats");
    const ex = await import("@/lib/data/export");
    const rv = await import("@/lib/data/review");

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
      dob: null, address: XSS, bbox: { x: 0.1, y: 0.1, w: 0.3, h: 0.1 }, ocrConfidence: 90, needsReview: serialNo === 2, issues: [],
    }));
    await ocr.saveOcrPage(A, v.saveOcrPageSchema.parse({ documentId: ids.processed, pageNo: 1, voters }));
    await ocr.finishProcessing(A, { documentId: ids.processed, pageCount: 1, expectedCount: 2 });
    ids.voter = (await rv.listVoters(A, ids.processed, 0, false))!.rows[0].id;

    ids.candidate = (await cd.saveCandidate(A, { position: "চেয়ারম্যান", name: XSS, symbolName: null, slogan: XSS, electionDate: null }))!;
    const img = (await up.createImageUpload(A, { kind: "photo", candidateId: ids.candidate, contentType: "image/jpeg", size: jpeg.length }))!;
    await fetch(img.uploadUrl, { method: "PUT", body: new Blob([jpeg]), headers: img.headers });
    ids.pendingImage = img.uploadId;
    ids.format = (await fm.saveFormat(A, { name: "A", line1: XSS, line2: null, postTitle: null, candidacy: null, slogan: null, symbolLeft: null, symbolRight: null, badge: null, callToAction: null, footer: null, imageColor: "bw" as const, isActive: true }))!;
    ids.export = (await ex.createExport(A, { ...filters, layout: "four_per_page" }, { candidateId: ids.candidate, formatId: ids.format }))!.id;

    snapshot = async () => ({
      review: await rv.getReviewSummary(A, ids.processed),
      voters: (await rv.listVoters(A, ids.processed, 0, false))!.rows,
      candidate: { ...(await cd.getCandidate(A, ids.candidate))!, photoUrl: null },
      format: await fm.getFormat(A, ids.format),
      export: await ex.getExport(A, ids.export),
      exportVoters: await ex.countExportVoters(A, filters),
    });
  }, 60_000);

  test("every read, write and delete as B looks like not-found; A unchanged", async () => {
    const before = await snapshot();
    const up = await import("@/lib/uploads");
    const ocr = await import("@/lib/data/ocr");
    const v = await import("@/lib/validation/ocr");
    const rv = await import("@/lib/data/review");
    const docs = await import("@/lib/data/documents");
    const cd = await import("@/lib/data/candidates");
    const fm = await import("@/lib/data/formats");
    const ex = await import("@/lib/data/export");
    const ds = await import("@/lib/data/designs");
    const dash = await import("@/lib/data/dashboard");

    // documents + OCR
    expect(await ocr.getProcessContext(B, ids.uploaded)).toBeNull();
    expect(await ocr.startProcessing(B, ids.uploaded, false)).toBeNull();
    expect(
      await ocr.saveOcrPage(B, v.saveOcrPageSchema.parse({ documentId: ids.processed, pageNo: 1, voters: [] })),
    ).toBe(false);
    expect(await ocr.finishProcessing(B, { documentId: ids.processed, pageCount: 1, expectedCount: 1 })).toBeFalsy();
    expect(await up.completePdfUpload(B, ids.uploaded)).toEqual({ ok: false, reason: "not_found" });
    expect(await docs.deleteDocument(B, ids.processed)).toBe(false);
    expect((await docs.listDocuments(B, { q: "", page: 1 })).rows).toEqual([]);

    // review
    expect(await rv.getReviewSummary(B, ids.processed)).toBeNull();
    expect(await rv.listVoters(B, ids.processed, 0, false)).toBeNull();
    expect(await rv.reviewPdfUrl(B, ids.processed)).toBeNull(); // #7: no presigned URL for A's key
    expect(await rv.confirmDocument(B, ids.processed)).toBeNull();
    const edit = { documentId: ids.processed, voterId: ids.voter, name: "hacked", voterNo: "1234567890", father: null, mother: null, profession: null, dob: null, address: null };
    expect(await rv.updateVoter(B, edit)).toBeNull();

    // candidates + images
    expect(await cd.getCandidate(B, ids.candidate)).toBeUndefined();
    expect(await cd.saveCandidate(B, { id: ids.candidate, position: "x", name: "hacked", symbolName: null, slogan: null, electionDate: null })).toBeNull();
    expect(await cd.deleteCandidate(B, ids.candidate)).toBe(false);
    expect(await up.createImageUpload(B, { kind: "photo", candidateId: ids.candidate, contentType: "image/jpeg", size: 10 })).toBeNull();
    expect(await up.completeImageUpload(B, ids.pendingImage)).toEqual({ ok: false, reason: "not_found" });

    // formats, designs, export
    expect(await fm.getFormat(B, ids.format)).toBeUndefined();
    expect(await fm.saveFormat(B, { id: ids.format, name: "hacked", line1: null, line2: null, postTitle: null, candidacy: null, slogan: null, symbolLeft: null, symbolRight: null, badge: null, callToAction: null, footer: null, imageColor: "bw" as const, isActive: true })).toBeNull();
    expect(await fm.deleteFormat(B, ids.format)).toBe(false);
    expect(await ds.saveSlipDesign(B, { layout: "four_per_page", candidateId: ids.candidate, formatId: null })).toBe(false);
    expect(await ds.saveSlipDesign(B, { layout: "four_per_page", candidateId: null, formatId: ids.format })).toBe(false);
    expect(await ds.getPreviewVoters(B, 6)).toBeNull();
    expect(await ex.getExport(B, ids.export)).toBeUndefined();
    expect(await ex.listExportVoters(B, filters, 0, 100)).toEqual([]);
    expect(await ex.createExport(B, { ...filters, layout: "four_per_page" }, { candidateId: null, formatId: null })).toBeNull();

    // lists and counts are empty for B
    expect(await cd.listCandidates(B)).toEqual([]);
    expect(await fm.listFormats(B)).toEqual([]);
    expect((await ex.listExports(B)).rows).toEqual([]);
    expect(await ex.exportOptions(B)).toEqual([]);
    const d = await dash.getDashboard(B);
    expect(JSON.stringify(d)).not.toContain(ids.processed);

    expect(await snapshot()).toEqual(before);
  });

  test("#8: markup in every user field round-trips verbatim as text", async () => {
    const rv = await import("@/lib/data/review");
    const cd = await import("@/lib/data/candidates");
    const fm = await import("@/lib/data/formats");
    const row = (await rv.listVoters(A, ids.processed, 0, false))!.rows[0];
    expect([row.name, row.address]).toEqual([XSS, XSS]);
    const c = (await cd.getCandidate(A, ids.candidate))!;
    expect([c.name, c.slogan]).toEqual([XSS, XSS]);
    expect((await fm.getFormat(A, ids.format))!.line1).toBe(XSS);
  });
});
