// Company profile + logo upload, press report counts (spec §10 P1 screens, §15 #2 #6 #16).
import { beforeAll, describe, expect, test } from "bun:test";

const ready = !!(process.env.TEST_DATABASE_URL && process.env.R2_BUCKET && process.env.R2_ENDPOINT);

describe.skipIf(!ready)("company profile + logo", () => {
  const A = "user_company_A";
  const B = "user_company_B";
  let co: typeof import("@/lib/data/company");
  let up: typeof import("@/lib/uploads");
  let r2: typeof import("@/lib/r2");
  let tenant: typeof import("@/lib/db/tenant");
  let s: typeof import("@/lib/db/schema");
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Array(40).fill(3), 0xff, 0xd9]);

  const logoKey = async (u: string) => {
    const { eq } = await import("drizzle-orm");
    const [r] = await tenant.withUser(u, (tx) => tx.select().from(s.companyProfile).where(eq(s.companyProfile.ownerId, u)));
    return r?.logoKey ?? null;
  };
  const uploadLogo = async (u: string, bytes = jpeg) => {
    const init = (await up.createImageUpload(u, { kind: "logo", contentType: "image/jpeg", size: bytes.length }))!;
    await fetch(init.uploadUrl, { method: "PUT", body: new Blob([bytes as BlobPart]), headers: init.headers });
    return init.uploadId;
  };

  beforeAll(async () => {
    co = await import("@/lib/data/company");
    up = await import("@/lib/uploads");
    r2 = await import("@/lib/r2");
    tenant = await import("@/lib/db/tenant");
    s = await import("@/lib/db/schema");
    const acc = await import("@/lib/data/account");
    for (const u of [A, B]) await acc.deleteAllUserData(u);
  });

  test("defaults, save and read back", async () => {
    expect(await co.getCompany(A)).toEqual({ name: null, address: null, mobile: null, logoUrl: null });
    await co.saveCompany(A, { name: "আমার প্রেস", address: "মুরাদনগর", mobile: "01712345678" });
    expect(await co.getCompany(A)).toMatchObject({ name: "আমার প্রেস", mobile: "01712345678", logoUrl: null });
  });

  test("logo: verified upload attaches; replacing deletes the old object; remove deletes it", async () => {
    expect(await up.completeImageUpload(A, await uploadLogo(A))).toEqual({ ok: true });
    const first = (await logoKey(A))!;
    expect(first).toMatch(new RegExp(`^u/${A}/logo/[0-9a-f-]{36}$`));
    expect((await co.getCompany(A)).logoUrl).toContain("X-Amz-Signature=");
    expect((await co.getCompany(A)).name).toBe("আমার প্রেস"); // text fields untouched

    expect(await up.completeImageUpload(A, await uploadLogo(A))).toEqual({ ok: true });
    const second = (await logoKey(A))!;
    expect(second).not.toBe(first);
    expect(await r2.headObject(first)).toBeNull();

    expect(await co.removeLogo(A)).toBe(true);
    expect(await logoKey(A)).toBeNull();
    expect(await r2.headObject(second)).toBeNull();
    expect(await co.removeLogo(A)).toBe(false);
  });

  test("logo upload for a user with no profile yet creates the profile", async () => {
    expect(await up.completeImageUpload(B, await uploadLogo(B))).toEqual({ ok: true });
    expect(await logoKey(B)).toMatch(new RegExp(`^u/${B}/logo/`));
    expect(await co.getCompany(B)).toMatchObject({ name: null });
  });

  test("a polyglot logo is rejected and deleted (#6)", async () => {
    const poly = new Uint8Array([...jpeg, ...new TextEncoder().encode("<script>alert(1)</script>")]);
    const id = await uploadLogo(A, poly);
    const [row] = await tenant.withUser(A, (tx) => tx.select().from(s.imageUploads));
    expect(await up.completeImageUpload(A, id)).toEqual({ ok: false, reason: "invalid_file" });
    expect(await r2.headObject(row.r2Key)).toBeNull();
  });

  test("B can't complete A's logo upload or see A's profile (#2)", async () => {
    const id = await uploadLogo(A);
    expect(await up.completeImageUpload(B, id)).toEqual({ ok: false, reason: "not_found" });
    expect((await co.getCompany(B)).name).toBeNull();
    expect(await up.completeImageUpload(A, id)).toEqual({ ok: true });
  });

  test("delete all data removes the profile, logo object and pending logo uploads (#16)", async () => {
    await uploadLogo(A); // pending, never completed
    const key = (await logoKey(A))!;
    const acc = await import("@/lib/data/account");
    await acc.deleteAllUserData(A);
    expect(await co.getCompany(A)).toEqual({ name: null, address: null, mobile: null, logoUrl: null });
    expect(await r2.headObject(key)).toBeNull();
    expect((await tenant.withUser(A, (tx) => tx.select().from(s.imageUploads))).length).toBe(0);
  });
});

describe.skipIf(!ready)("press report", () => {
  const A = "user_press_A";
  const B = "user_press_B";
  let press: typeof import("@/lib/data/press");

  async function list(meta: { wardNo: number; gender: "male" | "female" }, n: number, flagged = 0) {
    const up = await import("@/lib/uploads");
    const ocr = await import("@/lib/data/ocr");
    const v = await import("@/lib/validation/ocr");
    const pdf = new TextEncoder().encode("%PDF-1.4\n%%EOF\n");
    const init = await up.createPdfUpload(A, { contentType: "application/pdf", size: pdf.length, ...meta });
    await fetch(init.uploadUrl, { method: "PUT", body: new Blob([pdf]), headers: init.headers });
    await up.completePdfUpload(A, init.documentId);
    await ocr.startProcessing(A, init.documentId, false);
    const voters = Array.from({ length: n }, (_, i) => ({
      serialNo: i + 1, name: "নাম", voterNo: "123456789012", father: null, mother: null, profession: null, dob: null,
      address: null, bbox: { x: 0.1, y: 0.1, w: 0.3, h: 0.1 }, ocrConfidence: 90, needsReview: i < flagged, issues: [],
    }));
    const pages = Math.ceil(n / 20); // ≤ 60 voters per OCR page
    for (let p = 0; p < pages; p++) {
      const chunk = voters.slice(p * 20, p * 20 + 20);
      expect(await ocr.saveOcrPage(A, v.saveOcrPageSchema.parse({ documentId: init.documentId, pageNo: p + 1, voters: chunk }))).toBe(true);
    }
    await ocr.finishProcessing(A, { documentId: init.documentId, pageCount: pages, expectedCount: n });
  }

  beforeAll(async () => {
    press = await import("@/lib/data/press");
    const acc = await import("@/lib/data/account");
    for (const u of [A, B]) await acc.deleteAllUserData(u);
    await list({ wardNo: 1, gender: "male" }, 66);
    await list({ wardNo: 1, gender: "female" }, 73, 2); // 2 still need review → not counted
    await list({ wardNo: 2, gender: "male" }, 9);
  }, 60_000);

  test("per-ward male / female / total and A4 pages", async () => {
    const s = await press.pressSummary(A, { ward: null, layout: "four_per_page", paper: "A4" });
    expect(s.rows).toEqual([
      { ward: 1, male: 66, female: 71, total: 137, pages: 35 }, // ceil(137 / 4)
      { ward: 2, male: 9, female: 0, total: 9, pages: 3 },
    ]);
    expect(s.totals).toEqual({ male: 75, female: 71, total: 146, pages: 38 });
  });

  test("6 per page, A3 sheets (two A4 per sheet), single ward", async () => {
    const six = await press.pressSummary(A, { ward: 1, layout: "six_per_page", paper: "A4" });
    expect(six.rows).toEqual([{ ward: 1, male: 66, female: 71, total: 137, pages: 23 }]);
    const a3 = await press.pressSummary(A, { ward: 1, layout: "six_per_page", paper: "A3" });
    expect(a3.rows[0].pages).toBe(12); // ceil(23 / 2)
  });

  test("user B sees nothing (#2)", async () => {
    expect(await press.pressSummary(B, { ward: null, layout: "four_per_page", paper: "A4" })).toEqual({
      rows: [],
      totals: { male: 0, female: 0, total: 0, pages: 0 },
    });
  });
});
