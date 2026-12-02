import "server-only";
import { and, eq } from "drizzle-orm";
import { audit } from "@/lib/audit";
import { voterDocuments } from "@/lib/db/schema";
import { withUser } from "@/lib/db/tenant";
import { MAX_PDF_BYTES, sniff } from "@/lib/files";
import { deleteObject, headObject, newObjectKey, presignPut, readHead } from "@/lib/r2";
import type { PdfUploadInit } from "@/lib/validation/upload";

const PUT_TTL_SECONDS = 120;

/** Step 1: create a `pending` document row and a short-lived presigned PUT. */
export async function createPdfUpload(userId: string, input: PdfUploadInit, ip?: string | null) {
  const key = newObjectKey(userId, "pdf");
  const { sha256, size, contentType, ...meta } = input;
  const documentId = await withUser(userId, async (tx) => {
    const [row] = await tx
      .insert(voterDocuments)
      .values({ ownerId: userId, ...meta, r2Key: key, sizeBytes: size, sha256, status: "pending" })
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
