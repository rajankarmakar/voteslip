import "server-only";
import { and, eq } from "drizzle-orm";
import { audit } from "@/lib/audit";
import { candidates, companyProfile, imageUploads, voterDocuments } from "@/lib/db/schema";
import { withUser } from "@/lib/db/tenant";
import { isCleanImage, MAX_IMAGE_BYTES, MAX_PDF_BYTES, sniff } from "@/lib/files";
import { deleteObject, headObject, newObjectKey, presignPut, readHead, readObject } from "@/lib/r2";
import type { ImageUploadInit, PdfUploadInit } from "@/lib/validation/upload";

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

const IMAGE_MAGIC = { "image/jpeg": "jpeg", "image/webp": "webp" } as const;

/** Audit entity for an upload: the candidate, or the company profile for a logo. */
const target = (kind: "photo" | "symbol" | "logo") => (kind === "logo" ? "company_profile" : "candidates");

/**
 * Candidate photo/symbol or company logo, step 1. A candidate must be the caller's
 * own (RLS + explicit owner check); otherwise null, same as an unknown id.
 */
export async function createImageUpload(userId: string, input: ImageUploadInit, ip?: string | null) {
  const key = newObjectKey(userId, input.kind);
  const uploadId = await withUser(userId, async (tx) => {
    let candidateId: string | null = null;
    if (input.kind !== "logo") {
      const [cand] = await tx
        .select({ id: candidates.id })
        .from(candidates)
        .where(and(eq(candidates.id, input.candidateId), eq(candidates.ownerId, userId)))
        .limit(1);
      if (!cand) return null;
      candidateId = cand.id;
    }
    const [row] = await tx
      .insert(imageUploads)
      .values({
        ownerId: userId,
        candidateId,
        kind: input.kind,
        contentType: input.contentType,
        sizeBytes: input.size,
        r2Key: key,
      })
      .returning({ id: imageUploads.id });
    await audit(tx, userId, `${input.kind}.upload_init`, target(input.kind), candidateId ?? undefined, ip);
    return row.id;
  });
  if (!uploadId) return null;
  const put = await presignPut(key, input.contentType, input.size, PUT_TTL_SECONDS);
  return { uploadId, uploadUrl: put.url, headers: put.headers };
}

/**
 * Step 2: size + whole-file content must match what was declared and signed.
 * On success the key replaces the old one on the candidate (photo/symbol) or the
 * company profile (logo), and the old object is deleted. On any mismatch the
 * object and the pending row are deleted.
 */
export async function completeImageUpload(userId: string, uploadId: string, ip?: string | null): Promise<CompleteResult> {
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
  // Images are small (≤ 5 MB): check the whole file, not just the first bytes (polyglots).
  if (valid) valid = isCleanImage(await readObject(up.r2Key), IMAGE_MAGIC[up.contentType]);

  if (!valid) {
    if (head) await deleteObject(up.r2Key);
    await withUser(userId, async (tx) => {
      await tx.delete(imageUploads).where(eq(imageUploads.id, up.id));
      await audit(tx, userId, `${up.kind}.upload_rejected`, target(up.kind), up.candidateId ?? undefined, ip);
    });
    return { ok: false, reason: "invalid_file" };
  }

  const oldKey = await withUser(userId, async (tx) => {
    let old: string | null;
    if (up.kind === "logo") {
      const [cur] = await tx
        .select({ old: companyProfile.logoKey })
        .from(companyProfile)
        .where(eq(companyProfile.ownerId, userId))
        .for("update")
        .limit(1);
      old = cur?.old ?? null;
      await tx
        .insert(companyProfile)
        .values({ ownerId: userId, logoKey: up.r2Key })
        .onConflictDoUpdate({ target: companyProfile.ownerId, set: { logoKey: up.r2Key, updatedAt: new Date() } });
    } else {
      const column = up.kind === "photo" ? "photoKey" : "symbolKey";
      const [cand] = await tx
        .select({ old: candidates[column] })
        .from(candidates)
        .where(and(eq(candidates.id, up.candidateId!), eq(candidates.ownerId, userId)))
        .for("update")
        .limit(1);
      // Candidate deleted meanwhile: the FK cascade removed the upload row, nothing to attach.
      if (!cand) return undefined;
      old = cand.old;
      await tx.update(candidates).set({ [column]: up.r2Key }).where(eq(candidates.id, up.candidateId!));
    }
    await tx.delete(imageUploads).where(eq(imageUploads.id, up.id));
    await audit(tx, userId, `${up.kind}.upload`, target(up.kind), up.candidateId ?? undefined, ip);
    return old;
  });
  if (oldKey === undefined) {
    await deleteObject(up.r2Key);
    return { ok: false, reason: "not_found" };
  }
  if (oldKey) await deleteObject(oldKey);
  return { ok: true };
}
