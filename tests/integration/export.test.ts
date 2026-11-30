// Export: filters, export_log, print parts (spec §11, §15 #2).
import { beforeAll, describe, expect, test } from "bun:test";

const ready = !!(process.env.TEST_DATABASE_URL && process.env.R2_BUCKET && process.env.R2_ENDPOINT);

describe.skipIf(!ready)("export", () => {
  const A = "user_export_A";
  const B = "user_export_B";
  let ex: typeof import("@/lib/data/export");
  const base = { ward: null, area: null, gender: "all" as const, layout: "four_per_page" as const, includeReview: false };
  const noDesign = { candidateId: null, formatId: null };

  /** A processed list with `n` voters; every 5th needs review. */
  async function list(user: string, meta: { wardNo: number; areaName: string; gender: "male" | "female" }, n: number, process = true) {
    const up = await import("@/lib/uploads");
    const ocr = await import("@/lib/data/ocr");
    const v = await import("@/lib/validation/ocr");
    const pdf = new TextEncoder().encode("%PDF-1.4\n%%EOF\n");
    const init = await up.createPdfUpload(user, { contentType: "application/pdf", size: pdf.length, ...meta });
    await fetch(init.uploadUrl, { method: "PUT", body: new Blob([pdf]), headers: init.headers });
    await up.completePdfUpload(user, init.documentId);
    if (!process) return init.documentId;
    await ocr.startProcessing(user, init.documentId, false);
    const voters = Array.from({ length: n }, (_, i) => ({
      serialNo: n - i, // saved out of order on purpose
      name: `${meta.areaName} ${n - i}`, voterNo: "123456789012", father: null, mother: null, profession: null,
      dob: null, address: null, bbox: { x: 0.1, y: 0.1, w: 0.3, h: 0.1 }, ocrConfidence: 90,
      needsReview: (n - i) % 5 === 0, issues: [],
    }));
    expect(await ocr.saveOcrPage(user, v.saveOcrPageSchema.parse({ documentId: init.documentId, pageNo: 1, voters }))).toBe(true);
    await ocr.finishProcessing(user, { documentId: init.documentId, pageCount: 1, expectedCount: n });
    return init.documentId;
  }

  beforeAll(async () => {
    ex = await import("@/lib/data/export");
    const tenant = await import("@/lib/db/tenant");
    const s = await import("@/lib/db/schema");
    for (const u of [A, B]) {
      await tenant.withUser(u, async (tx) => {
        await tx.delete(s.voterDocuments);
        await tx.delete(s.exportLog);
      });
    }
    await list(A, { wardNo: 2, areaName: "পশ্চিমপাড়া", gender: "female" }, 10);
    await list(A, { wardNo: 1, areaName: "পূর্বপাড়া", gender: "male" }, 20);
    await list(A, { wardNo: 1, areaName: "পূর্বপাড়া", gender: "female" }, 5);
    await list(A, { wardNo: 9, areaName: "অপ্রসেসড", gender: "male" }, 0, false); // uploaded, never processed
  }, 60_000);

  test("filter options list processed lists only", async () => {
    expect(await ex.exportOptions(A)).toEqual([
      { ward: 1, area: "পূর্বপাড়া" },
      { ward: 2, area: "পশ্চিমপাড়া" },
    ]);
  });

  test("counts by ward / area / gender; needs-review excluded by default", async () => {
    expect(await ex.countExportVoters(A, base)).toBe(28); // 35 minus 7 flagged
    expect(await ex.countExportVoters(A, { ...base, includeReview: true })).toBe(35);
    expect(await ex.countExportVoters(A, { ...base, ward: 1 })).toBe(20);
    expect(await ex.countExportVoters(A, { ...base, ward: 1, gender: "male" })).toBe(16);
    expect(await ex.countExportVoters(A, { ...base, area: "পশ্চিমপাড়া" })).toBe(8);
    expect(await ex.countExportVoters(A, { ...base, ward: 9 })).toBe(0);
  });

  test("createExport writes one export_log row with filters + design", async () => {
    const cd = await import("@/lib/data/candidates");
    const c = (await cd.saveCandidate(A, { position: "চেয়ারম্যান", name: "ক", symbolName: null, slogan: null, electionDate: null }))!;
    const r = (await ex.createExport(A, { ...base, ward: 1, layout: "six_per_page" }, { candidateId: c, formatId: null }))!;
    expect(r.voterCount).toBe(20);
    const rec = (await ex.getExport(A, r.id))!;
    expect(rec).toMatchObject({
      layout: "six_per_page",
      voterCount: 20,
      filters: { ward: 1, area: null, gender: "all", includeReview: false, candidateId: c, formatId: null },
    });
    expect((await ex.listExports(A)).rows.map((e) => e.id)).toContain(r.id);
  });

  test("nobody matches → no export row", async () => {
    const before = (await ex.listExports(A)).total;
    expect(await ex.createExport(A, { ...base, ward: 9 }, noDesign)).toBeNull();
    expect((await ex.listExports(A)).total).toBe(before);
  });

  test("voters in stable order (ward, area, list, serial) with their list's ward/area; parts by offset", async () => {
    const all = await ex.listExportVoters(A, { ...base, includeReview: true }, 0, 100);
    expect(all.length).toBe(35);
    expect(all.slice(0, 3).map((v) => [v.wardNo, v.serialNo])).toEqual([[1, 1], [1, 2], [1, 3]]);
    expect(all[34]).toMatchObject({ wardNo: 2, areaName: "পশ্চিমপাড়া", serialNo: 10 });
    const part2 = await ex.listExportVoters(A, { ...base, includeReview: true }, 30, 30);
    expect(part2).toEqual(all.slice(30));
  });

  test("user B: no options, no voters, can't open A's export (#2)", async () => {
    const r = (await ex.createExport(A, base, noDesign))!;
    expect(await ex.getExport(B, r.id)).toBeUndefined();
    expect((await ex.listExports(B)).rows).toEqual([]);
    expect(await ex.exportOptions(B)).toEqual([]);
    expect(await ex.countExportVoters(B, { ...base, includeReview: true })).toBe(0);
    expect(await ex.listExportVoters(B, { ...base, includeReview: true }, 0, 100)).toEqual([]);
    expect(await ex.createExport(B, base, noDesign)).toBeNull();
  });
});
