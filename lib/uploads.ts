import "server-only";
import { and, eq } from "drizzle-orm";
import { audit } from "@/lib/audit";
import { imageUploads, userSettings, voterDocuments } from "@/lib/db/schema";
import { DEFAULT_SLIP_TEXT } from "@/lib/validation/slip";
import { withUser } from "@/lib/db/tenant";
import { isCleanImage, MAX_IMAGE_BYTES, MAX_PDF_BYTES, sniff } from "@/lib/files";
import { deleteObject, headObject, newObjectKey, presignPut, readHead, readObject } from "@/lib/r2";
import type { PdfUploadInit, PosterUploadInit } from "@/lib/validation/upload";

const PUT_TTL_SECONDS = 120;

/**
 * Step 1: create a `pending` document row and a short-lived presigned PUT.
 * The list starts with the user's slip defaults (settings), then keeps its own copy.
 */
export async function createPdfUpload(userId: string, input: PdfUploadInit, ip?: string | null) {
  const key = newObjectKey(userId, "pdf");
  const { sha256, size, contentType, ...meta } = input;
  const documentId = await withUser(userId, async (tx) => {
    const [defaults] = await tx
      .select({
        slipLine1: userSettings.slipLine1,
        slipLine2: userSettings.slipLine2,
        slipFooter: userSettings.slipFooter,
        perPage: userSettings.perPage,
      })
      .from(userSettings)
      .where(eq(userSettings.ownerId, userId))
      .limit(1);
    const [row] = await tx
      .insert(voterDocuments)
      .values({ ownerId: userId, ...(defaults ?? DEFAULT_SLIP_TEXT), ...meta, r2Key: key, sizeBytes: size, sha256, status: "pending" })
      .returning({ id: voterDocuments.id });
    await audit(tx, userId, "document.upload_init", "voter_documents", row.id, ip);
    return row.id;
  });
  const put = await presignPut(key, contentType, size, PUT_TTL_SECONDS);
  return { documentId, uploadUrl: put.url, headers: put.headers };
}

export type CompleteResult = { ok: true } | { ok: false; reason: "not_found" | "invalid_file" };

/**
 * Step 2: verify what actually landed in storage (size + magic bytes).
 * On any mismatch the object AND the row are deleted.
 */
export async function completePdfUpload(userId: string, documentId: string, ip?: string | null): Promise<CompleteResult> {
  const doc = await withUser(userId, async (tx) => {
    const [row] = await tx
      .select({ id: voterDocuments.id, key: voterDocuments.r2Key, size: voterDocuments.sizeBytes, status: voterDocuments.status })
      .from(voterDocuments)
      .where(and(eq(voterDocuments.id, documentId), eq(voterDocuments.ownerId, userId)))
      .limit(1);
    return row;
  });
  // Another user's id, an unknown id, or an already-completed upload all look the same.
  if (!doc || doc.status !== "pending") return { ok: false, reason: "not_found" };

  const head = await headObject(doc.key);
  let valid = !!head && head.size === doc.size && head.size <= MAX_PDF_BYTES;
  if (valid) valid = sniff(await readHead(doc.key, 8)) === "pdf";

  if (!valid) {
    if (head) await deleteObject(doc.key);
    await withUser(userId, async (tx) => {
      await tx.delete(voterDocuments).where(eq(voterDocuments.id, doc.id));
      await audit(tx, userId, "document.upload_rejected", "voter_documents", doc.id, ip);
    });
    return { ok: false, reason: "invalid_file" };
  }

  await withUser(userId, async (tx) => {
    await tx.update(voterDocuments).set({ status: "uploaded" }).where(eq(voterDocuments.id, doc.id));
    await audit(tx, userId, "document.upload", "voter_documents", doc.id, ip);
  });
  return { ok: true };
}

/**
 * Poster, step 1: a pending upload row for one of the caller's own lists (RLS + explicit
 * owner check + composite FK). null for an unknown id, another user's list, or an
 * unfinished PDF upload, alike.
 */
export async function createPosterUpload(userId: string, input: PosterUploadInit, ip?: string | null) {
  const key = newObjectKey(userId, "poster");
  const uploadId = await withUser(userId, async (tx) => {
    const [doc] = await tx
      .select({ id: voterDocuments.id, status: voterDocuments.status })
      .from(voterDocuments)
      .where(and(eq(voterDocuments.id, input.documentId), eq(voterDocuments.ownerId, userId)))
      .limit(1);
    if (!doc || doc.status === "pending") return null;
    const [row] = await tx
      .insert(imageUploads)
      .values({
        ownerId: userId,
        documentId: doc.id,
        kind: "poster",
        contentType: input.contentType,
        sizeBytes: input.size,
        r2Key: key,
      })
      .returning({ id: imageUploads.id });
    await audit(tx, userId, "poster.upload_init", "voter_documents", doc.id, ip);
    return row.id;
  });
  if (!uploadId) return null;
  const put = await presignPut(key, input.contentType, input.size, PUT_TTL_SECONDS);
  return { uploadId, uploadUrl: put.url, headers: put.headers };
}

/**
 * Poster, step 2: size + whole-file content must match what was declared and signed
 * (one clean JPEG, nothing appended). On success the key replaces the list's old poster,
 * whose object is deleted. On any mismatch the object and the pending row are deleted.
 */
export async function completePosterUpload(userId: string, uploadId: string, ip?: string | null): Promise<CompleteResult> {
  const up = await withUser(userId, async (tx) => {
    const [row] = await tx
      .select()
      .from(imageUploads)
      .where(and(eq(imageUploads.id, uploadId), eq(imageUploads.ownerId, userId)))
      .limit(1);
    return row;
  });
  if (!up) return { ok: false, reason: "not_found" };

  const head = await headObject(up.r2Key);
  let valid = !!head && head.size === up.sizeBytes && head.size <= MAX_IMAGE_BYTES;
  if (valid) valid = isCleanImage(await readObject(up.r2Key), "jpeg");

  if (!valid) {
    if (head) await deleteObject(up.r2Key);
    await withUser(userId, async (tx) => {
      await tx.delete(imageUploads).where(eq(imageUploads.id, up.id));
      await audit(tx, userId, "poster.upload_rejected", "voter_documents", up.documentId, ip);
    });
    return { ok: false, reason: "invalid_file" };
  }

  const oldKey = await withUser(userId, async (tx) => {
    const [doc] = await tx
      .select({ old: voterDocuments.posterKey })
      .from(voterDocuments)
      .where(and(eq(voterDocuments.id, up.documentId), eq(voterDocuments.ownerId, userId)))
      .for("update")
      .limit(1);
    // List deleted meanwhile: the FK cascade removed the upload row, nothing to attach.
    if (!doc) return undefined;
    await tx.update(voterDocuments).set({ posterKey: up.r2Key }).where(eq(voterDocuments.id, up.documentId));
    await tx.delete(imageUploads).where(eq(imageUploads.id, up.id));
    await audit(tx, userId, "poster.upload", "voter_documents", up.documentId, ip);
    return doc.old;
  });
  if (oldKey === undefined) {
    await deleteObject(up.r2Key);
    return { ok: false, reason: "not_found" };
  }
  if (oldKey) await deleteObject(oldKey);
  return { ok: true };
}
