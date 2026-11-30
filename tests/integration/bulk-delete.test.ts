// Bulk delete on the documents table (spec §15 #2 #16): rows + stored PDFs, own lists only.
import { beforeAll, describe, expect, test } from "bun:test";

const ready = !!(process.env.TEST_DATABASE_URL && process.env.R2_BUCKET && process.env.R2_ENDPOINT);

describe.skipIf(!ready)("bulk delete documents", () => {
  const A = "user_bulk_A";
  const B = "user_bulk_B";
  let docs: typeof import("@/lib/data/documents");
  let r2: typeof import("@/lib/r2");
  let tenant: typeof import("@/lib/db/tenant");
  let s: typeof import("@/lib/db/schema");
  const pdf = new TextEncoder().encode("%PDF-1.4\n%%EOF\n");

  async function list(user: string) {
    const up = await import("@/lib/uploads");
    const init = await up.createPdfUpload(user, { contentType: "application/pdf", size: pdf.length, gender: "male" });
    await fetch(init.uploadUrl, { method: "PUT", body: new Blob([pdf]), headers: init.headers });
    await up.completePdfUpload(user, init.documentId);
    const { eq } = await import("drizzle-orm");
    const [row] = await tenant.withUser(user, (tx) =>
      tx.select({ id: s.voterDocuments.id, key: s.voterDocuments.r2Key }).from(s.voterDocuments).where(eq(s.voterDocuments.id, init.documentId)),
    );
    return row;
  }
  const ids = async (u: string) =>
    (await tenant.withUser(u, (tx) => tx.select({ id: s.voterDocuments.id }).from(s.voterDocuments))).map((r) => r.id).sort();

  beforeAll(async () => {
    docs = await import("@/lib/data/documents");
    r2 = await import("@/lib/r2");
    tenant = await import("@/lib/db/tenant");
    s = await import("@/lib/db/schema");
    const acc = await import("@/lib/data/account");
    for (const u of [A, B]) await acc.deleteAllUserData(u);
  });

  test("deletes the selected own lists and their PDFs; skips others' and unknown ids (#2, #16)", async () => {
    const [a1, a2, a3] = [await list(A), await list(A), await list(A)];
    const b1 = await list(B);
    const n = await docs.deleteDocuments(A, [a1.id, a2.id, a2.id, b1.id, crypto.randomUUID()]);
    expect(n).toBe(2); // duplicates once; B's and unknown ids skipped silently
    expect(await ids(A)).toEqual([a3.id]);
    for (const k of [a1.key, a2.key]) expect(await r2.headObject(k)).toBeNull();
    expect(await r2.headObject(a3.key)).not.toBeNull();
    expect(await ids(B)).toEqual([b1.id]);
    expect(await r2.headObject(b1.key)).not.toBeNull();
  });

  test("voters cascade; audit has one entry per deleted list", async () => {
    const d = await list(A);
    const ocr = await import("@/lib/data/ocr");
    const v = await import("@/lib/validation/ocr");
    await ocr.startProcessing(A, d.id, false);
    await ocr.saveOcrPage(A, v.saveOcrPageSchema.parse({ documentId: d.id, pageNo: 1, voters: [{
      serialNo: 1, name: "ক", voterNo: "123456789012", father: null, mother: null, profession: null, dob: null,
      address: null, bbox: { x: 0.1, y: 0.1, w: 0.3, h: 0.1 }, ocrConfidence: 90, needsReview: false, issues: [],
    }] }));
    expect(await docs.deleteDocuments(A, [d.id])).toBe(1);
    const { eq, and } = await import("drizzle-orm");
    expect((await tenant.withUser(A, (tx) => tx.select().from(s.voters).where(eq(s.voters.documentId, d.id)))).length).toBe(0);
    const audits = await tenant.withUser(A, (tx) =>
      tx.select().from(s.auditLog).where(and(eq(s.auditLog.action, "document.delete"), eq(s.auditLog.entityId, d.id))),
    );
    expect(audits.length).toBe(1);
  });

  test("nothing to do: empty list, only others' ids; single delete still works", async () => {
    const b2 = await list(B);
    expect(await docs.deleteDocuments(A, [])).toBe(0);
    expect(await docs.deleteDocuments(A, [b2.id])).toBe(0);
    expect(await ids(B)).toContain(b2.id);
    const a = await list(A);
    expect(await docs.deleteDocument(A, a.id)).toBe(true);
    expect(await docs.deleteDocument(A, a.id)).toBe(false);
  });
});
