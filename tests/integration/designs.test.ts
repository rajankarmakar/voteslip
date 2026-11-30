// Saved slip design (layout + own candidate + own format), spec §15 #2.
import { beforeAll, describe, expect, test } from "bun:test";

describe.skipIf(!process.env.TEST_DATABASE_URL)("slip design", () => {
  const A = "user_design_A";
  const B = "user_design_B";
  let d: typeof import("@/lib/data/designs");
  let cd: typeof import("@/lib/data/candidates");
  let fm: typeof import("@/lib/data/formats");
  const noText = { line1: null, line2: null, postTitle: null, candidacy: null, slogan: null, symbolLeft: null, symbolRight: null, badge: null, callToAction: null, footer: null, imageColor: "bw" as const };
  const cand = { position: "চেয়ারম্যান", name: "ক", symbolName: null, slogan: null, electionDate: null };

  beforeAll(async () => {
    d = await import("@/lib/data/designs");
    cd = await import("@/lib/data/candidates");
    fm = await import("@/lib/data/formats");
    const tenant = await import("@/lib/db/tenant");
    const s = await import("@/lib/db/schema");
    for (const u of [A, B]) {
      await tenant.withUser(u, async (tx) => {
        await tx.delete(s.userSettings);
        await tx.delete(s.candidates);
        await tx.delete(s.slipFormats);
        await tx.delete(s.voterDocuments);
      });
    }
  });

  test("defaults when nothing saved", async () => {
    expect(await d.getSlipDesign(A)).toEqual({
      layout: "four_per_page",
      candidateId: null,
      formatId: null,
      digits: "bn",
      serialMode: "list_order",
      serialStart: 1,
    });
    expect(await d.getPreviewVoters(A, 4)).toBeNull();
  });

  test("save layout + own candidate + format; settings stay intact", async () => {
    const settings = await import("@/lib/data/settings");
    const { DEFAULT_SETTINGS } = await import("@/lib/validation/settings");
    const tenant = await import("@/lib/db/tenant");
    await tenant.withUser(A, (tx) => settings.upsertSettings(tx, A, { ...DEFAULT_SETTINGS, digits: "en" }));
    const c = (await cd.saveCandidate(A, cand))!;
    const f = (await fm.saveFormat(A, { ...noText, name: "f", isActive: true }))!;
    expect(await d.saveSlipDesign(A, { layout: "six_per_page", candidateId: c, formatId: f })).toBe(true);
    expect(await d.getSlipDesign(A)).toMatchObject({ layout: "six_per_page", candidateId: c, formatId: f, digits: "en" });
  });

  test("deleting the candidate/format clears only that choice", async () => {
    const c = (await cd.saveCandidate(A, cand))!;
    const f = (await fm.saveFormat(A, { ...noText, name: "f2", isActive: true }))!;
    await d.saveSlipDesign(A, { layout: "four_per_page", candidateId: c, formatId: f });
    await cd.deleteCandidate(A, c);
    expect(await d.getSlipDesign(A)).toMatchObject({ layout: "four_per_page", candidateId: null, formatId: f });
    await fm.deleteFormat(A, f);
    expect(await d.getSlipDesign(A)).toMatchObject({ candidateId: null, formatId: null, digits: "en" });
  });

  test("user B cannot save A's candidate or format into their design (#2)", async () => {
    const c = (await cd.saveCandidate(A, cand))!;
    const f = (await fm.saveFormat(A, { ...noText, name: "A", isActive: true }))!;
    expect(await d.saveSlipDesign(B, { layout: "four_per_page", candidateId: c, formatId: null })).toBe(false);
    expect(await d.saveSlipDesign(B, { layout: "four_per_page", candidateId: null, formatId: f })).toBe(false);
    expect((await d.getSlipDesign(B)).candidateId).toBeNull();
  });

  test("preview voters come from the latest processed list, in serial order", async () => {
    const up = await import("@/lib/uploads");
    const ocr = await import("@/lib/data/ocr");
    if (!process.env.R2_BUCKET) return;
    const pdf = new TextEncoder().encode("%PDF-1.4\n%%EOF\n");
    const init = await up.createPdfUpload(A, { contentType: "application/pdf", size: pdf.length, gender: "male", wardNo: 4, areaName: "মধ্যপাড়া" });
    await fetch(init.uploadUrl, { method: "PUT", body: new Blob([pdf]), headers: init.headers });
    await up.completePdfUpload(A, init.documentId);
    expect(await d.getPreviewVoters(A, 4)).toBeNull(); // not processed yet

    await ocr.startProcessing(A, init.documentId, false);
    const v = await import("@/lib/validation/ocr");
    const voters = [3, 1, 2, 4, 5].map((serialNo) => ({
      serialNo, name: `নাম ${serialNo}`, voterNo: "123456789012", father: null, mother: null, profession: null,
      dob: null, address: null, bbox: { x: 0.1, y: 0.1, w: 0.3, h: 0.1 }, ocrConfidence: 90, needsReview: false, issues: [],
    }));
    expect(await ocr.saveOcrPage(A, v.saveOcrPageSchema.parse({ documentId: init.documentId, pageNo: 1, voters }))).toBe(true);
    await ocr.finishProcessing(A, { documentId: init.documentId, pageCount: 1, expectedCount: 5 });

    const p = (await d.getPreviewVoters(A, 4))!;
    expect(p.voters.map((v) => v.serialNo)).toEqual([1, 2, 3, 4]);
    expect(p).toMatchObject({ wardNo: 4, areaName: "মধ্যপাড়া" });
    expect(await d.getPreviewVoters(B, 4)).toBeNull();
  });
});
