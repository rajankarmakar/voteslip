// Candidates + photo/symbol uploads against the test DB and local storage
// (spec §7 "File upload", §15 #2 #6 #7 #8).
import { beforeAll, describe, expect, test } from "bun:test";

const ready = !!(process.env.TEST_DATABASE_URL && process.env.R2_BUCKET && process.env.R2_ENDPOINT);

describe.skipIf(!ready)("candidates", () => {
  const A = "user_cand_A";
  const B = "user_cand_B";
  let cd: typeof import("@/lib/data/candidates");
  let up: typeof import("@/lib/uploads");
  let r2: typeof import("@/lib/r2");
  let tenant: typeof import("@/lib/db/tenant");
  let s: typeof import("@/lib/db/schema");

  // Smallest valid headers are enough: the server checks magic bytes, not pixels.
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Array(60).fill(0), 0xff, 0xd9]);
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new Array(40).fill(0)]);
  const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');

  const row = (user: string, id: string) =>
    tenant.withUser(user, async (tx) => {
      const { eq } = await import("drizzle-orm");
      const [r] = await tx.select().from(s.candidates).where(eq(s.candidates.id, id));
      return r;
    });

  const pendingCount = (user: string) => tenant.withUser(user, async (tx) => (await tx.select().from(s.imageUploads)).length);

  async function upload(user: string, candidateId: string, kind: "photo" | "symbol", bytes: Uint8Array, contentType: "image/jpeg" | "image/webp" = "image/jpeg") {
    const init = await up.createImageUpload(user, { kind, candidateId, contentType, size: bytes.length });
    if (!init) return null;
    const res = await fetch(init.uploadUrl, { method: "PUT", body: new Blob([bytes as BlobPart]), headers: init.headers });
    expect(res.status).toBe(200);
    return init;
  }

  const create = (user: string, name = "রাকিব আহমেদ") =>
    cd.saveCandidate(user, {
      position: "চেয়ারম্যান",
      name,
      symbolName: "মাছ",
      slogan: "মাছ মার্কায় ভোট দিন",
      electionDate: "2027-01-15",
    }) as Promise<string>;

  beforeAll(async () => {
    cd = await import("@/lib/data/candidates");
    up = await import("@/lib/uploads");
    r2 = await import("@/lib/r2");
    tenant = await import("@/lib/db/tenant");
    s = await import("@/lib/db/schema");
    for (const u of [A, B]) await tenant.withUser(u, (tx) => tx.delete(s.candidates));
  });

  test("create, read back, update", async () => {
    const id = await create(A);
    const c = await cd.getCandidate(A, id);
    expect(c).toMatchObject({ name: "রাকিব আহমেদ", symbolName: "মাছ", electionDate: "2027-01-15", photoUrl: null });

    expect(await cd.saveCandidate(A, { id, position: "মেম্বার", name: "নতুন নাম", symbolName: null, slogan: null, electionDate: null })).toBe(id);
    expect(await cd.getCandidate(A, id)).toMatchObject({ position: "মেম্বার", name: "নতুন নাম", slogan: null, electionDate: null });
    expect((await cd.listCandidates(A)).map((x) => x.id)).toContain(id);
  });

  test("candidate with photo + symbol saved; key never leaves the server (spec §15 done-when)", async () => {
    const id = await create(A);
    const photo = await upload(A, id, "photo", jpeg);
    expect(await up.completeImageUpload(A, photo!.uploadId)).toEqual({ ok: true });
    const symbol = await upload(A, id, "symbol", jpeg);
    expect(await up.completeImageUpload(A, symbol!.uploadId)).toEqual({ ok: true });

    const r = await row(A, id);
    expect(r.photoKey).toMatch(new RegExp(`^u/${A}/photo/[0-9a-f-]{36}$`));
    expect(r.symbolKey).toMatch(new RegExp(`^u/${A}/symbol/[0-9a-f-]{36}$`));
    expect(await pendingCount(A)).toBe(0);

    const view = await cd.getCandidate(A, id);
    expect(view!.photoUrl).toContain("X-Amz-Signature=");
    expect(Object.keys(view!)).not.toContain("photoKey");
    const got = await fetch(view!.photoUrl!);
    expect(new Uint8Array(await got.arrayBuffer())).toEqual(jpeg);
  });

  test("replacing a photo deletes the old object", async () => {
    const id = await create(A);
    await up.completeImageUpload(A, (await upload(A, id, "photo", jpeg))!.uploadId);
    const oldKey = (await row(A, id)).photoKey!;
    await up.completeImageUpload(A, (await upload(A, id, "photo", jpeg))!.uploadId);
    const newKey = (await row(A, id)).photoKey!;
    expect(newKey).not.toBe(oldKey);
    expect(await r2.headObject(oldKey)).toBeNull();
    expect(await r2.headObject(newKey)).not.toBeNull();
  });

  test("bytes that don't match the declared type are rejected and deleted (#6)", async () => {
    const id = await create(A);
    for (const [bytes, type] of [
      [svg, "image/jpeg"],
      [png, "image/jpeg"], // PNG must be re-encoded first; declared and actual type must match
      [jpeg, "image/webp"],
    ] as const) {
      const init = await upload(A, id, "photo", bytes, type);
      const key = (await tenant.withUser(A, (tx) => tx.select().from(s.imageUploads)))[0].r2Key;
      expect(await up.completeImageUpload(A, init!.uploadId)).toEqual({ ok: false, reason: "invalid_file" });
      expect(await r2.headObject(key)).toBeNull();
      expect(await pendingCount(A)).toBe(0);
    }
    expect((await row(A, id)).photoKey).toBeNull();
  });

  test("completing twice, or with nothing uploaded, fails", async () => {
    const id = await create(A);
    const init = await up.createImageUpload(A, { kind: "symbol", candidateId: id, contentType: "image/jpeg", size: jpeg.length });
    expect(await up.completeImageUpload(A, init!.uploadId)).toEqual({ ok: false, reason: "invalid_file" });
    expect(await up.completeImageUpload(A, init!.uploadId)).toEqual({ ok: false, reason: "not_found" });
  });

  test("user B cannot see, edit, upload to, complete or delete A's candidate (#2, #7)", async () => {
    const id = await create(A);
    expect(await cd.getCandidate(B, id)).toBeUndefined();
    expect(await cd.listCandidates(B)).toEqual([]);
    expect(await cd.saveCandidate(B, { id, position: "x", name: "hacked", symbolName: null, slogan: null, electionDate: null })).toBeNull();
    expect((await row(A, id)).name).toBe("রাকিব আহমেদ");

    expect(await up.createImageUpload(B, { kind: "photo", candidateId: id, contentType: "image/jpeg", size: 10 })).toBeNull();
    const aUpload = await upload(A, id, "photo", jpeg);
    expect(await up.completeImageUpload(B, aUpload!.uploadId)).toEqual({ ok: false, reason: "not_found" });
    expect(await up.completeImageUpload(A, aUpload!.uploadId)).toEqual({ ok: true });

    expect(await cd.deleteCandidate(B, id)).toBe(false);
    expect(await row(A, id)).toBeDefined();
  });

  test("delete removes the row, its images and pending uploads from storage", async () => {
    const id = await create(A);
    await up.completeImageUpload(A, (await upload(A, id, "photo", jpeg))!.uploadId);
    await up.completeImageUpload(A, (await upload(A, id, "symbol", jpeg))!.uploadId);
    await upload(A, id, "photo", jpeg); // uploaded but never completed
    const { photoKey, symbolKey } = await row(A, id);
    const pendingKey = (await tenant.withUser(A, (tx) => tx.select().from(s.imageUploads)))[0].r2Key;

    expect(await cd.deleteCandidate(A, id)).toBe(true);
    expect(await row(A, id)).toBeUndefined();
    expect(await pendingCount(A)).toBe(0);
    for (const k of [photoKey!, symbolKey!, pendingKey]) expect(await r2.headObject(k)).toBeNull();
  });

  test("an image completed after its candidate was deleted is not attached and is removed", async () => {
    const id = await create(A);
    const init = await upload(A, id, "photo", jpeg);
    const key = (await tenant.withUser(A, (tx) => tx.select().from(s.imageUploads)))[0].r2Key;
    await cd.deleteCandidate(A, id);
    expect(await up.completeImageUpload(A, init!.uploadId)).toEqual({ ok: false, reason: "not_found" });
    expect(await r2.headObject(key)).toBeNull();
  });

  test("remove photo or symbol: key cleared, stored file deleted, the other one kept", async () => {
    const id = await create(A);
    await up.completeImageUpload(A, (await upload(A, id, "photo", jpeg))!.uploadId);
    await up.completeImageUpload(A, (await upload(A, id, "symbol", jpeg))!.uploadId);
    const { photoKey, symbolKey } = await row(A, id);

    expect(await cd.removeCandidateImage(A, id, "photo")).toBe(true);
    expect((await row(A, id)).photoKey).toBeNull();
    expect(await r2.headObject(photoKey!)).toBeNull();
    expect((await row(A, id)).symbolKey).toBe(symbolKey); // symbol untouched
    expect((await cd.getCandidate(A, id))!.photoUrl).toBeNull();
    expect(await cd.removeCandidateImage(A, id, "photo")).toBe(false); // nothing left to remove

    expect(await cd.removeCandidateImage(A, id, "symbol")).toBe(true);
    expect((await row(A, id)).symbolKey).toBeNull();
    expect(await r2.headObject(symbolKey!)).toBeNull();

    // a new photo can be added again afterwards
    expect(await up.completeImageUpload(A, (await upload(A, id, "photo", jpeg))!.uploadId)).toEqual({ ok: true });
    expect((await row(A, id)).photoKey).not.toBeNull();
  });

  test("user B cannot remove A's candidate images (#2)", async () => {
    const id = await create(A);
    await up.completeImageUpload(A, (await upload(A, id, "photo", jpeg))!.uploadId);
    const { photoKey } = await row(A, id);
    expect(await cd.removeCandidateImage(B, id, "photo")).toBe(false);
    expect((await row(A, id)).photoKey).toBe(photoKey);
    expect(await r2.headObject(photoKey!)).not.toBeNull();
  });

  test("markup in names is stored and returned verbatim as text (#8)", async () => {
    const XSS = "<img src=x onerror=alert(1)>";
    const id = await create(A, XSS);
    expect((await cd.getCandidate(A, id))!.name).toBe(XSS);
  });
});
