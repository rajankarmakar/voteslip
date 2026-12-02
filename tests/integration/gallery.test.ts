// PR 3 of the gallery: the picker's list, reusing a checked PDF without a scan, deleting files
// (lib/data/files, lib/uploads createList). Synthetic lists only (no personal data).
import { beforeAll, describe, expect, test } from "bun:test";
import { syntheticVoterList } from "../helpers/synthetic-list";
import { uploadFile, uploadedList } from "../helpers/lists";

const ready = !!(process.env.TEST_DATABASE_URL && process.env.R2_BUCKET && process.env.R2_ENDPOINT);

describe.skipIf(!ready)("gallery: pick, reuse, delete", () => {
  const A = "user_gallery_A";
  const B = "user_gallery_B";
  let up: typeof import("@/lib/uploads");
  let gallery: typeof import("@/lib/data/files");
  let lists: typeof import("@/lib/data/lists");
  let slips: typeof import("@/lib/data/slips");
  let r2: typeof import("@/lib/r2");
  let tenant: typeof import("@/lib/db/tenant");
  let s: typeof import("@/lib/db/schema");
  let eq: typeof import("drizzle-orm").eq;

  let n = 0;
  const jpeg = () => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Array(40).fill(n++ % 250), 0xff, 0xd9]);

  /** Store a list's boxes and mark it checked (or failed), as a finished scan does. */
  async function markScanned(user: string, documentId: string, boxes: Awaited<ReturnType<typeof syntheticVoterList>>["voters"], status: "ocr_done" | "failed") {
    await tenant.withUser(user, async (tx) => {
      await tx.insert(s.voters).values(
        boxes.map((v, i) => ({ ownerId: user, documentId, serialNo: i + 1, readSerial: i + 1, pageNo: v.pageNo, bbox: v.bbox })),
      );
      await tx.update(s.voterDocuments).set({ status, pageCount: 2, expectedCount: boxes.length }).where(eq(s.voterDocuments.id, documentId));
    });
  }

  const doc = async (user: string, id: string) => {
    const [d] = await tenant.withUser(user, (tx) => tx.select().from(s.voterDocuments).where(eq(s.voterDocuments.id, id)));
    return d;
  };
  const boxesOf = (user: string, id: string) =>
    tenant.withUser(user, (tx) =>
      tx.select({ serialNo: s.voters.serialNo, pageNo: s.voters.pageNo, bbox: s.voters.bbox }).from(s.voters).where(eq(s.voters.documentId, id)).orderBy(s.voters.serialNo),
    );
  const keyOf = async (user: string, fileId: string) => {
    const [f] = await tenant.withUser(user, (tx) => tx.select({ k: s.files.r2Key }).from(s.files).where(eq(s.files.id, fileId)));
    return f?.k ?? null;
  };

  beforeAll(async () => {
    process.env.APP_ORIGIN ??= "https://voteslip.test";
    up = await import("@/lib/uploads");
    gallery = await import("@/lib/data/files");
    lists = await import("@/lib/data/lists");
    slips = await import("@/lib/data/slips");
    r2 = await import("@/lib/r2");
    tenant = await import("@/lib/db/tenant");
    s = await import("@/lib/db/schema");
    ({ eq } = await import("drizzle-orm"));
    const acc = await import("@/lib/data/account");
    for (const u of [A, B]) await acc.deleteAllUserData(u);
  });

  test("a PDF checked once makes new lists ready at once: same boxes, no scan", async () => {
    const list = await syntheticVoterList(9);
    const first = await uploadedList(A, list.pdf);
    expect(await lists.scanState(A, first.documentId)).toBeNull(); // not scanned yet: a new list needs its scan

    await markScanned(A, first.documentId, list.voters, "ocr_done");
    const second = await up.createList(A, { fileId: first.fileId, gender: "female", fileName: "আবার.pdf" });
    expect(await lists.scanState(A, second!)).toEqual({ found: 9, expected: 9 });
    const d = await doc(A, second!);
    expect([d.status, d.pageCount, d.fileName, d.gender]).toEqual(["ocr_done", 2, "আবার.pdf", "female"]);
    expect(await boxesOf(A, second!)).toEqual(await boxesOf(A, first.documentId));

    // and it prints like any checked list
    expect(await slips.requestSlips(A, second!)).toMatchObject({ state: "queued", total: 9 });

    // re-uploading the same bytes is the same file, so it is ready at once too
    const again = await uploadedList(A, list.pdf);
    expect(again.fileId).toBe(first.fileId);
    expect(await lists.scanState(A, again.documentId)).toEqual({ found: 9, expected: 9 });
  });

  test("a list whose check failed is never copied: the new list is scanned", async () => {
    const list = await syntheticVoterList(5);
    const bad = await uploadedList(A, list.pdf);
    await markScanned(A, bad.documentId, list.voters, "failed");
    const next = await up.createList(A, { fileId: bad.fileId, gender: "male" });
    expect(await lists.scanState(A, next!)).toBeNull();
    expect((await doc(A, next!)).status).toBe("uploaded");
    expect(await boxesOf(A, next!)).toEqual([]);
  });

  test("the picker lists your own ready files of one kind, with how many lists use each", async () => {
    const pdfs = await gallery.listGallery(A, "pdf");
    expect(pdfs.length).toBeGreaterThanOrEqual(2);
    expect(pdfs.every((p) => p.url === null)).toBe(true);
    const scanned = pdfs.find((p) => p.scanned)!;
    expect(scanned.lists).toBe(3);
    expect(JSON.stringify(pdfs)).not.toContain(`u/${A}/`); // no storage keys

    const pending = await up.createFileUpload(A, { kind: "pdf", contentType: "application/pdf", size: 10 });
    expect((await gallery.listGallery(A, "pdf")).some((p) => p.id === pending.fileId)).toBe(false);

    const image = await uploadFile(A, jpeg(), "image", "poster.jpg");
    const images = await gallery.listGallery(A, "image");
    expect(images.map((i) => i.id)).toEqual([image]);
    expect(images[0]).toMatchObject({ fileName: "poster.jpg", lists: 0, scanned: false });
    expect(images[0].url).toContain("X-Amz-Signature=");

    expect(await gallery.listGallery(B, "pdf")).toEqual([]);
    expect(await gallery.listGallery(B, "image")).toEqual([]);
  });

  test("delete: a PDF in use is refused; an unused one goes, object too", async () => {
    const list = await syntheticVoterList(3);
    const used = await uploadedList(A, list.pdf);
    expect(await gallery.deleteFile(A, used.fileId)).toEqual({ ok: false, reason: "in_use", lists: 1 });
    expect(await gallery.deleteFile(B, used.fileId)).toEqual({ ok: false, reason: "not_found" });

    const docs = await import("@/lib/data/documents");
    await docs.deleteDocument(A, used.documentId);
    const key = (await keyOf(A, used.fileId))!;
    expect(await gallery.deleteFile(A, used.fileId)).toEqual({ ok: true });
    expect(await keyOf(A, used.fileId)).toBeNull();
    expect(await r2.headObject(key)).toBeNull();
    expect(await gallery.deleteFile(A, used.fileId)).toEqual({ ok: false, reason: "not_found" });
  });

  test("delete: an image in use comes off its lists (their QR page has no poster then)", async () => {
    const list = await syntheticVoterList(2);
    const { documentId } = await uploadedList(A, list.pdf);
    const image = await uploadFile(A, jpeg(), "image");
    expect(await up.setListPoster(A, documentId, image)).toBe(true);
    const code = (await doc(A, documentId)).qrCode;
    expect(await lists.posterForCode(code)).toMatchObject({ found: true, posterUrl: expect.stringContaining("X-Amz-Signature=") });

    expect(await gallery.deleteFile(B, image)).toEqual({ ok: false, reason: "not_found" });
    expect(await gallery.deleteFile(A, image)).toEqual({ ok: true });
    expect((await doc(A, documentId)).posterFileId).toBeNull();
    expect(await lists.posterForCode(code)).toEqual({ found: true, posterUrl: null });
  });
});
