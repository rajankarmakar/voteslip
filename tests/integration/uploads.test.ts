// Upload flow against the local S3 storage + test DB (spec §7 "File upload", §15 #5 #6 #7 #10).
import { beforeAll, describe, expect, test } from "bun:test";

const ready = !!(process.env.TEST_DATABASE_URL && process.env.R2_BUCKET && process.env.R2_ENDPOINT);

describe.skipIf(!ready)("PDF upload", () => {
  const A = "user_upload_A";
  const B = "user_upload_B";
  let up: typeof import("@/lib/uploads");
  let r2: typeof import("@/lib/r2");
  let tenant: typeof import("@/lib/db/tenant");
  let schema: typeof import("@/lib/db/schema");

  const pdfBytes = new TextEncoder().encode("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");
  const fakeBytes = new TextEncoder().encode("this is not a pdf, just text named .pdf!!");

  const docRow = (user: string, id: string) =>
    tenant.withUser(user, async (tx) => {
      const { eq } = await import("drizzle-orm");
      const [row] = await tx.select().from(schema.voterDocuments).where(eq(schema.voterDocuments.id, id));
      return row;
    });

  const put = (url: string, body: Uint8Array, type = "application/pdf") =>
    fetch(url, { method: "PUT", body: new Blob([body as BlobPart]), headers: { "Content-Type": type } });

  beforeAll(async () => {
    up = await import("@/lib/uploads");
    r2 = await import("@/lib/r2");
    tenant = await import("@/lib/db/tenant");
    schema = await import("@/lib/db/schema");
    for (const u of [A, B]) await tenant.withUser(u, (tx) => tx.delete(schema.voterDocuments));
  });

  test("real PDF: init → PUT → complete marks it uploaded", async () => {
    const init = await up.createPdfUpload(A, { contentType: "application/pdf", size: pdfBytes.length, gender: "male" });
    expect(init.uploadUrl).toContain("X-Amz-Signature="); // short-lived signed URL
    expect(init.uploadUrl).toContain("X-Amz-SignedHeaders=content-length%3Bcontent-type");
    expect((await docRow(A, init.documentId)).status).toBe("pending");

    const res = await put(init.uploadUrl, pdfBytes);
    expect(res.status).toBe(200);

    expect(await up.completePdfUpload(A, init.documentId)).toEqual({ ok: true });
    const row = await docRow(A, init.documentId);
    expect(row.status).toBe("uploaded");
    expect(row.r2Key).toMatch(new RegExp(`^u/${A}/pdf/[0-9a-f-]{36}$`));
    expect(await r2.headObject(row.r2Key)).not.toBeNull();
  });

  test("fake .pdf is rejected; object and row are deleted (#6)", async () => {
    const init = await up.createPdfUpload(A, { contentType: "application/pdf", size: fakeBytes.length, gender: "female" });
    const key = (await docRow(A, init.documentId)).r2Key;
    expect((await put(init.uploadUrl, fakeBytes)).status).toBe(200);

    expect(await up.completePdfUpload(A, init.documentId)).toEqual({ ok: false, reason: "invalid_file" });
    expect(await docRow(A, init.documentId)).toBeUndefined();
    expect(await r2.headObject(key)).toBeNull();
  });

  test("uploading a different size than declared fails the signature", async () => {
    const init = await up.createPdfUpload(A, { contentType: "application/pdf", size: pdfBytes.length, gender: "male" });
    const bigger = new Uint8Array(pdfBytes.length + 500);
    bigger.set(pdfBytes);
    const res = await put(init.uploadUrl, bigger);
    expect(res.ok).toBe(false);
    expect(await up.completePdfUpload(A, init.documentId)).toEqual({ ok: false, reason: "invalid_file" });
  });

  test("uploading with a different content type fails the signature", async () => {
    const init = await up.createPdfUpload(A, { contentType: "application/pdf", size: pdfBytes.length, gender: "male" });
    const res = await put(init.uploadUrl, pdfBytes, "text/html");
    expect(res.ok).toBe(false);
  });

  test("user B cannot complete (or see) user A's upload (#7)", async () => {
    const init = await up.createPdfUpload(A, { contentType: "application/pdf", size: pdfBytes.length, gender: "male" });
    await put(init.uploadUrl, pdfBytes);
    expect(await up.completePdfUpload(B, init.documentId)).toEqual({ ok: false, reason: "not_found" });
    expect(await docRow(B, init.documentId)).toBeUndefined();
    expect((await docRow(A, init.documentId)).status).toBe("pending"); // untouched
  });

  test("completing twice → not_found the second time", async () => {
    const init = await up.createPdfUpload(A, { contentType: "application/pdf", size: pdfBytes.length, gender: "male" });
    await put(init.uploadUrl, pdfBytes);
    expect((await up.completePdfUpload(A, init.documentId)).ok).toBe(true);
    expect(await up.completePdfUpload(A, init.documentId)).toEqual({ ok: false, reason: "not_found" });
  });

  test("unsigned access to a stored object is denied (#15)", async () => {
    const init = await up.createPdfUpload(A, { contentType: "application/pdf", size: pdfBytes.length, gender: "male" });
    await put(init.uploadUrl, pdfBytes);
    const plain = init.uploadUrl.split("?")[0];
    expect((await fetch(plain)).ok).toBe(false);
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
