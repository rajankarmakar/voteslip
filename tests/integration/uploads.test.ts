// Upload flow against the local S3 storage + test DB (spec §7 "File upload", §15 #5 #6 #7 #10).
import { beforeAll, describe, expect, test } from "bun:test";

const ready = !!(process.env.TEST_DATABASE_URL && process.env.R2_BUCKET && process.env.R2_ENDPOINT);

describe.skipIf(!ready)("gallery uploads (migration 0016)", () => {
  const A = "user_upload_A";
  const B = "user_upload_B";
  let up: typeof import("@/lib/uploads");
  let r2: typeof import("@/lib/r2");
  let tenant: typeof import("@/lib/db/tenant");
  let schema: typeof import("@/lib/db/schema");
  let eq: typeof import("drizzle-orm").eq;

  // Each test gets its own bytes (a counter in a PDF comment): the gallery folds equal bytes.
  let n = 0;
  const pdfBytes = () => new TextEncoder().encode(`%PDF-1.4\n%${Date.now()}-${n++}\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n`);
  const fakeBytes = new TextEncoder().encode("this is not a pdf, just text named .pdf!!");
  const sha = async (b: Uint8Array) =>
    Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", b as BufferSource)), (x) => x.toString(16).padStart(2, "0")).join("");

  const fileRow = (user: string, id: string) =>
    tenant.withUser(user, async (tx) => {
      const [row] = await tx.select().from(schema.files).where(eq(schema.files.id, id));
      return row;
    });

  const put = (url: string, body: Uint8Array, type = "application/pdf") =>
    fetch(url, { method: "PUT", body: new Blob([body as BlobPart]), headers: { "Content-Type": type } });

  async function initPdf(user: string, bytes: Uint8Array, sha256?: string) {
    const init = await up.createFileUpload(user, { kind: "pdf", contentType: "application/pdf", size: bytes.length, sha256 });
    if (init.reused) throw new Error("unexpected reuse");
    return init;
  }

  /** A small clean JPEG (made with the canvas, as the browser's re-encode does). */
  async function jpeg(color: string) {
    const { createCanvas } = await import("@napi-rs/canvas");
    const c = createCanvas(40, 60);
    const ctx = c.getContext("2d");
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 40, 60);
    return new Uint8Array(c.toBuffer("image/jpeg"));
  }

  beforeAll(async () => {
    up = await import("@/lib/uploads");
    r2 = await import("@/lib/r2");
    tenant = await import("@/lib/db/tenant");
    schema = await import("@/lib/db/schema");
    ({ eq } = await import("drizzle-orm"));
    for (const u of [A, B]) {
      await tenant.withUser(u, async (tx) => {
        await tx.delete(schema.voterDocuments);
        await tx.delete(schema.files);
      });
    }
  });

  test("real PDF: init → PUT → complete makes a ready gallery file", async () => {
    const bytes = pdfBytes();
    const init = await initPdf(A, bytes);
    expect(init.uploadUrl).toContain("X-Amz-Signature="); // short-lived signed URL
    expect(init.uploadUrl).toContain("X-Amz-SignedHeaders=content-length%3Bcontent-type");
    expect((await fileRow(A, init.fileId)).status).toBe("pending");

    expect((await put(init.uploadUrl, bytes)).status).toBe(200);
    expect(await up.completeFileUpload(A, init.fileId)).toEqual({ ok: true, fileId: init.fileId });
    const row = await fileRow(A, init.fileId);
    expect(row.status).toBe("ready");
    expect(row.sha256).toBe(await sha(bytes)); // the server's own hash of what landed
    expect(row.r2Key).toMatch(new RegExp(`^u/${A}/pdf/[0-9a-f-]{36}$`));
    expect(await r2.headObject(row.r2Key)).not.toBeNull();
  });

  test("fake .pdf is rejected; object and row are deleted (#6)", async () => {
    const init = await initPdf(A, fakeBytes);
    const key = (await fileRow(A, init.fileId)).r2Key;
    expect((await put(init.uploadUrl, fakeBytes)).status).toBe(200);

    expect(await up.completeFileUpload(A, init.fileId)).toEqual({ ok: false, reason: "invalid_file" });
    expect(await fileRow(A, init.fileId)).toBeUndefined();
    expect(await r2.headObject(key)).toBeNull();
  });

  test("uploading a different size than declared fails the signature", async () => {
    const bytes = pdfBytes();
    const init = await initPdf(A, bytes);
    const bigger = new Uint8Array(bytes.length + 500);
    bigger.set(bytes);
    expect((await put(init.uploadUrl, bigger)).ok).toBe(false);
    expect(await up.completeFileUpload(A, init.fileId)).toEqual({ ok: false, reason: "invalid_file" });
  });

  test("uploading with a different content type fails the signature", async () => {
    const bytes = pdfBytes();
    const init = await initPdf(A, bytes);
    expect((await put(init.uploadUrl, bytes, "text/html")).ok).toBe(false);
  });

  test("user B cannot complete (or see) user A's upload (#7)", async () => {
    const bytes = pdfBytes();
    const init = await initPdf(A, bytes);
    await put(init.uploadUrl, bytes);
    expect(await up.completeFileUpload(B, init.fileId)).toEqual({ ok: false, reason: "not_found" });
    expect(await fileRow(B, init.fileId)).toBeUndefined();
    expect((await fileRow(A, init.fileId)).status).toBe("pending"); // untouched
  });

  test("completing twice → not_found the second time", async () => {
    const bytes = pdfBytes();
    const init = await initPdf(A, bytes);
    await put(init.uploadUrl, bytes);
    expect((await up.completeFileUpload(A, init.fileId)).ok).toBe(true);
    expect(await up.completeFileUpload(A, init.fileId)).toEqual({ ok: false, reason: "not_found" });
  });

  test("unsigned access to a stored object is denied (#15)", async () => {
    const bytes = pdfBytes();
    const init = await initPdf(A, bytes);
    await put(init.uploadUrl, bytes);
    const plain = init.uploadUrl.split("?")[0];
    expect((await fetch(plain)).ok).toBe(false);
  });

  test("the same bytes are stored once: a second upload folds into the first", async () => {
    const bytes = pdfBytes();
    const first = await initPdf(A, bytes);
    await put(first.uploadUrl, bytes);
    await up.completeFileUpload(A, first.fileId);

    // without a hash from the browser: uploaded, then dropped by the server
    const second = await initPdf(A, bytes);
    const secondKey = (await fileRow(A, second.fileId)).r2Key;
    await put(second.uploadUrl, bytes);
    expect(await up.completeFileUpload(A, second.fileId)).toEqual({ ok: true, fileId: first.fileId });
    expect(await fileRow(A, second.fileId)).toBeUndefined();
    expect(await r2.headObject(secondKey)).toBeNull();

    // with the browser's hash: nothing is uploaded at all
    const third = await up.createFileUpload(A, { kind: "pdf", contentType: "application/pdf", size: bytes.length, sha256: await sha(bytes) });
    expect(third).toEqual({ fileId: first.fileId, reused: true });
  });

  test("another user's hash never matches: B uploads its own copy", async () => {
    const bytes = pdfBytes();
    const a = await initPdf(A, bytes);
    await put(a.uploadUrl, bytes);
    await up.completeFileUpload(A, a.fileId);
    const b = await up.createFileUpload(B, { kind: "pdf", contentType: "application/pdf", size: bytes.length, sha256: await sha(bytes) });
    expect(b.reused).toBe(false);
    expect(b.fileId).not.toBe(a.fileId);
  });

  test("images: a clean JPEG becomes ready; a PDF sent as an image is rejected", async () => {
    const img = await jpeg("#c00");
    const init = await up.createFileUpload(A, { kind: "image", contentType: "image/jpeg", size: img.length });
    if (init.reused) throw new Error("unexpected reuse");
    await put(init.uploadUrl, img, "image/jpeg");
    expect(await up.completeFileUpload(A, init.fileId)).toEqual({ ok: true, fileId: init.fileId });
    expect((await fileRow(A, init.fileId)).r2Key).toMatch(new RegExp(`^u/${A}/image/`));

    const bytes = pdfBytes();
    const bad = await up.createFileUpload(A, { kind: "image", contentType: "image/jpeg", size: bytes.length });
    if (bad.reused) throw new Error("unexpected reuse");
    await put(bad.uploadUrl, bytes, "image/jpeg");
    expect(await up.completeFileUpload(A, bad.fileId)).toEqual({ ok: false, reason: "invalid_file" });
  });

  test("lists: made only from your own ready PDF; many lists share one file", async () => {
    const bytes = pdfBytes();
    const init = await initPdf(A, bytes);
    expect(await up.createList(A, { fileId: init.fileId, gender: "male" })).toBeNull(); // still pending
    await put(init.uploadUrl, bytes);
    await up.completeFileUpload(A, init.fileId);

    const one = await up.createList(A, { fileId: init.fileId, gender: "male" });
    const two = await up.createList(A, { fileId: init.fileId, gender: "female" });
    expect(one).not.toBeNull();
    expect(two).not.toBe(one);
    expect(await up.createList(B, { fileId: init.fileId, gender: "male" })).toBeNull(); // not B's

    const img = await jpeg("#0c0");
    const i = await up.createFileUpload(A, { kind: "image", contentType: "image/jpeg", size: img.length });
    if (i.reused) throw new Error("unexpected reuse");
    await put(i.uploadUrl, img, "image/jpeg");
    await up.completeFileUpload(A, i.fileId);
    expect(await up.createList(A, { fileId: i.fileId, gender: "male" })).toBeNull(); // an image is no list

    // posters: an image only, your own only; taking it off keeps the image
    expect(await up.setListPoster(A, one!, init.fileId)).toBe(false);
    expect(await up.setListPoster(B, one!, i.fileId)).toBe(false);
    expect(await up.setListPoster(A, one!, i.fileId)).toBe(true);
    expect(await up.setListPoster(A, two!, i.fileId)).toBe(true);
    expect(await up.setListPoster(A, one!, null)).toBe(true);
    expect((await fileRow(A, i.fileId)).status).toBe("ready");
    expect(await r2.headObject((await fileRow(A, i.fileId)).r2Key)).not.toBeNull();
  });
});

describe.skipIf(!process.env.UPSTASH_REDIS_REST_URL)("rate limit (#10)", () => {
  test("upload init allows 20 per hour, then blocks", async () => {
    const { allow } = await import("@/lib/ratelimit");
    const id = `test_${crypto.randomUUID()}`;
    const results: boolean[] = [];
    for (let i = 0; i < 21; i++) results.push(await allow("uploadInit", id));
    expect(results.slice(0, 20).every(Boolean)).toBe(true);
    expect(results[20]).toBe(false);
  });

  test("no identifier → blocked (fail closed)", async () => {
    const { allow } = await import("@/lib/ratelimit");
    expect(await allow("uploadInit", null, undefined)).toBe(false);
  });
});
