// PR 5: each list's slip details, poster and public QR page (/p/<code>).
import { beforeAll, describe, expect, test } from "bun:test";

const ready = !!(process.env.TEST_DATABASE_URL && process.env.R2_BUCKET && process.env.R2_ENDPOINT);

describe.skipIf(!ready)("list details, poster, QR", () => {
  const A = "user_list_A";
  const B = "user_list_B";
  let up: typeof import("@/lib/uploads");
  let lists: typeof import("@/lib/data/lists");
  let docs: typeof import("@/lib/data/documents");
  let r2: typeof import("@/lib/r2");
  let tenant: typeof import("@/lib/db/tenant");
  let s: typeof import("@/lib/db/schema");
  let drizzle: typeof import("drizzle-orm");

  const pdf = new TextEncoder().encode("%PDF-1.4\n%%EOF\n");
  const jpeg = (fill: number) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Array(40).fill(fill), 0xff, 0xd9]);
  const details = {
    centerName: "রহিমপুর সরকারি প্রাথমিক বিদ্যালয়",
    areaName: "তেতুইতলা",
    wardNo: 9,
    slipLine1: "আসন্ন জাতীয় সংসদ নির্বাচন",
    slipLine2: "কুমিল্লা-০৭ আসন",
    slipFooter: "প্রচারে: দোকান",
    perPage: 4 as const,
  };

  async function list(user: string, complete = true) {
    const init = await up.createPdfUpload(user, { contentType: "application/pdf", size: pdf.length, gender: "female", centerName: "কেন্দ্র" });
    await fetch(init.uploadUrl, { method: "PUT", body: new Blob([pdf]), headers: init.headers });
    if (complete) await up.completePdfUpload(user, init.documentId);
    return init.documentId;
  }

  async function poster(user: string, documentId: string, bytes: Uint8Array) {
    const init = await up.createPosterUpload(user, { kind: "poster", documentId, contentType: "image/jpeg", size: bytes.length });
    if (!init) return null;
    await fetch(init.uploadUrl, { method: "PUT", body: new Blob([bytes as BlobPart]), headers: init.headers });
    return up.completePosterUpload(user, init.uploadId);
  }

  const row = async (user: string, id: string) => {
    const [r] = await tenant.withUser(user, (tx) => tx.select().from(s.voterDocuments).where(drizzle.eq(s.voterDocuments.id, id)));
    return r;
  };

  beforeAll(async () => {
    up = await import("@/lib/uploads");
    lists = await import("@/lib/data/lists");
    docs = await import("@/lib/data/documents");
    r2 = await import("@/lib/r2");
    tenant = await import("@/lib/db/tenant");
    s = await import("@/lib/db/schema");
    drizzle = await import("drizzle-orm");
    const acc = await import("@/lib/data/account");
    for (const u of [A, B]) await acc.deleteAllUserData(u);
  });

  test("a new list copies the slip defaults from settings, then keeps its own copy", async () => {
    const settings = await import("@/lib/data/settings");
    const { DEFAULT_SETTINGS } = await import("@/lib/validation/settings");
    const mine = { ...DEFAULT_SETTINGS, slipLine1: "শিরোনাম", slipLine2: "দ্বিতীয়", slipFooter: "নিচে", perPage: 4 as const };
    await tenant.withUser(A, (tx) => settings.upsertSettings(tx, A, mine));
    const id = await list(A);
    const r = await row(A, id);
    expect([r.slipLine1, r.slipLine2, r.slipFooter, r.perPage, r.centerName]).toEqual(["শিরোনাম", "দ্বিতীয়", "নিচে", 4, "কেন্দ্র"]);
    expect(r.qrCode).toMatch(/^[0-9a-f]{16}$/);

    await tenant.withUser(A, (tx) => settings.upsertSettings(tx, A, { ...mine, slipLine1: "নতুন" }));
    expect((await row(A, id)).slipLine1).toBe("শিরোনাম");
    // A user without settings starts with the default text (migration 0015), 6 per page.
    const { DEFAULT_SLIP_TEXT } = await import("@/lib/validation/slip");
    const b = await row(B, await list(B));
    expect([b.slipLine1, b.slipLine2, b.slipFooter, b.perPage]).toEqual([
      DEFAULT_SLIP_TEXT.slipLine1,
      DEFAULT_SLIP_TEXT.slipLine2,
      DEFAULT_SLIP_TEXT.slipFooter,
      6,
    ]);
    // Every line is optional: a list may print it blank.
    expect(await lists.updateListDetails(B, b.id, { ...details, slipLine1: "", slipLine2: "", slipFooter: "" })).toBe(true);
    expect((await row(B, b.id)).slipFooter).toBe("");
  });

  test("details save for the owner only", async () => {
    const id = await list(A);
    expect(await lists.updateListDetails(B, id, details)).toBe(false);
    expect(await lists.updateListDetails(A, id, details)).toBe(true);
    const got = await lists.getListDetails(A, id);
    expect(got).toMatchObject({ ...details, posterUrl: null });
    expect(await lists.getListDetails(B, id)).toBeNull();
    // An unfinished upload has no details page.
    expect(await lists.getListDetails(A, await list(A, false))).toBeNull();
  });

  test("poster: upload, replace (old object deleted), remove", async () => {
    const id = await list(A);
    expect(await poster(A, id, jpeg(1))).toEqual({ ok: true });
    const first = (await row(A, id)).posterKey!;
    expect(first).toStartWith(`u/${A}/poster/`);
    expect((await lists.getListDetails(A, id))!.posterUrl).toContain("X-Amz-Signature=");

    expect(await poster(A, id, jpeg(2))).toEqual({ ok: true });
    const second = (await row(A, id)).posterKey!;
    expect(second).not.toBe(first);
    expect(await r2.headObject(first)).toBeNull();

    expect(await lists.removePoster(B, id)).toBe(false);
    expect(await lists.removePoster(A, id)).toBe(true);
    expect((await row(A, id)).posterKey).toBeNull();
    expect(await r2.headObject(second)).toBeNull();
  });

  test("poster: bad content is rejected and removed; another user's list is not found", async () => {
    const id = await list(A);
    const junk = new TextEncoder().encode("<svg onload=alert(1)>not a jpeg</svg>");
    expect(await poster(A, id, junk)).toEqual({ ok: false, reason: "invalid_file" });
    const polyglot = new Uint8Array([...jpeg(0).slice(0, 10), ...new TextEncoder().encode("<script>"), 0xff, 0xd9]);
    expect(await poster(A, id, polyglot)).toEqual({ ok: false, reason: "invalid_file" });
    expect((await row(A, id)).posterKey).toBeNull();
    expect(await tenant.withUser(A, (tx) => tx.select().from(s.imageUploads))).toEqual([]);

    expect(await poster(B, id, jpeg(1))).toBeNull(); // B cannot attach a poster to A's list
    expect(await poster(A, await list(A, false), jpeg(1))).toBeNull(); // nor to an unfinished upload
    // B cannot complete A's pending upload either.
    const init = (await up.createPosterUpload(A, { kind: "poster", documentId: id, contentType: "image/jpeg", size: 44 }))!;
    expect(await up.completePosterUpload(B, init.uploadId)).toEqual({ ok: false, reason: "not_found" });
  });

  test("public QR lookup: unknown code, no poster, poster; pending lists are invisible", async () => {
    expect(await lists.posterForCode("0000000000000000")).toEqual({ found: false });
    expect(await lists.posterForCode("not-a-code")).toEqual({ found: false });

    const id = await list(A);
    const code = (await row(A, id)).qrCode;
    expect(await lists.posterForCode(code)).toEqual({ found: true, posterUrl: null });
    await poster(A, id, jpeg(3));
    const r = await lists.posterForCode(code);
    expect(r.found && r.posterUrl).toContain("X-Amz-Signature=");

    const pending = await list(A, false);
    expect(await lists.posterForCode((await row(A, pending)).qrCode)).toEqual({ found: false });
  });

  test("deleting a list deletes its poster object and closes its QR page", async () => {
    const id = await list(A);
    await poster(A, id, jpeg(4));
    const { posterKey, qrCode } = await row(A, id);
    expect(await docs.deleteDocument(A, id)).toBe(true);
    expect(await r2.headObject(posterKey!)).toBeNull();
    expect(await lists.posterForCode(qrCode)).toEqual({ found: false });
  });
});
