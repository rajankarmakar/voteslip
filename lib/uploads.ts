import "server-only";
import { createHash } from "node:crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import { audit } from "@/lib/audit";
import { files, userSettings, voterDocuments, type FileKind } from "@/lib/db/schema";
import { DEFAULT_SLIP_TEXT } from "@/lib/validation/slip";
import { withUser, type Tx } from "@/lib/db/tenant";
import { isCleanImage, MAX_IMAGE_BYTES, MAX_PDF_BYTES, sniff } from "@/lib/files";
import { deleteObject, headObject, newObjectKey, presignPut, readHead, readObject, sha256Object } from "@/lib/r2";
import type { FileUploadInit, NewList } from "@/lib/validation/upload";

// The gallery (migration 0016): every voter-list PDF and poster image is uploaded once into
// `files` and then used by any number of lists. Upload = init (pending row + presigned PUT),
// then complete (the server checks and hashes what landed). Identical bytes are kept once.

const PUT_TTL_SECONDS = 120;

/** One of the user's own ready files of this kind, by its verified hash. */
async function readyByHash(tx: Tx, userId: string, kind: FileKind, sha256: string) {
  const [f] = await tx
    .select({ id: files.id })
    .from(files)
    .where(and(eq(files.ownerId, userId), eq(files.kind, kind), eq(files.status, "ready"), eq(files.sha256, sha256)))
    .limit(1);
  return f?.id ?? null;
}

export type FileUploadStart =
  /** the user already has these bytes: nothing to upload */
  | { fileId: string; reused: true }
  | { fileId: string; reused: false; uploadUrl: string; headers: Record<string, string> };

/**
 * Step 1: reuse a stored file with the same content, or create a `pending` file and a
 * short-lived presigned PUT. A wrong `sha256` from the browser can only point at another of
 * the user's own files (the hash lookup is owner-scoped), never at anyone else's.
 */
export async function createFileUpload(userId: string, input: FileUploadInit, ip?: string | null): Promise<FileUploadStart> {
  const key = newObjectKey(userId, input.kind);
  const r = await withUser(userId, async (tx) => {
    if (input.sha256) {
      const same = await readyByHash(tx, userId, input.kind, input.sha256);
      if (same) {
        await audit(tx, userId, "file.reuse", "files", same, ip);
        return { fileId: same, reused: true as const };
      }
    }
    const [row] = await tx
      .insert(files)
      .values({
        ownerId: userId,
        kind: input.kind,
        contentType: input.contentType,
        sizeBytes: input.size,
        fileName: input.fileName || null,
        r2Key: key,
      })
      .returning({ id: files.id });
    await audit(tx, userId, "file.upload_init", "files", row.id, ip);
    return { fileId: row.id, reused: false as const };
  });
  if (r.reused) return r;
  const put = await presignPut(key, input.contentType, input.size, PUT_TTL_SECONDS);
  return { ...r, uploadUrl: put.url, headers: put.headers };
}

export type CompleteResult = { ok: true; fileId: string } | { ok: false; reason: "not_found" | "invalid_file" };

/**
 * Step 2: check what actually landed in storage (size, and magic bytes for a PDF or a whole
 * clean JPEG for an image) and hash it. On any mismatch the object and the row are deleted.
 * When the user already has the same bytes, the new copy is dropped and the stored file's id
 * is returned instead: each content is stored once.
 */
export async function completeFileUpload(userId: string, fileId: string, ip?: string | null): Promise<CompleteResult> {
  const f = await withUser(userId, async (tx) => {
    const [row] = await tx
      .select({ id: files.id, kind: files.kind, key: files.r2Key, size: files.sizeBytes, status: files.status })
      .from(files)
      .where(and(eq(files.id, fileId), eq(files.ownerId, userId)))
      .limit(1);
    return row;
  });
  // Another user's id, an unknown id, or an already-completed upload all look the same.
  if (!f || f.status !== "pending") return { ok: false, reason: "not_found" };

  const head = await headObject(f.key);
  const max = f.kind === "pdf" ? MAX_PDF_BYTES : MAX_IMAGE_BYTES;
  let sha256: string | null = null;
  if (head && head.size === f.size && head.size <= max) {
    if (f.kind === "pdf") {
      if (sniff(await readHead(f.key, 8)) === "pdf") sha256 = await sha256Object(f.key);
    } else {
      const bytes = await readObject(f.key);
      if (isCleanImage(bytes, "jpeg")) sha256 = createHash("sha256").update(bytes).digest("hex");
    }
  }

  if (!sha256) {
    if (head) await deleteObject(f.key);
    await withUser(userId, async (tx) => {
      await tx.delete(files).where(and(eq(files.id, f.id), eq(files.status, "pending")));
      await audit(tx, userId, "file.upload_rejected", "files", f.id, ip);
    });
    return { ok: false, reason: "invalid_file" };
  }

  const r = await withUser(userId, async (tx) => {
    // Serialise completes of the same content per user, so two uploads of one file cannot
    // both become ready (the unique index would refuse the second anyway).
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`${userId}:${f.kind}:${sha256}`}))`);
    const same = await readyByHash(tx, userId, f.kind, sha256);
    if (same) {
      const gone = await tx
        .delete(files)
        .where(and(eq(files.id, f.id), eq(files.status, "pending")))
        .returning({ id: files.id });
      if (gone.length === 0) return null; // completed twice at once: the other call won
      await audit(tx, userId, "file.upload_duplicate", "files", same, ip);
      return { fileId: same, dropKey: true };
    }
    const done = await tx
      .update(files)
      .set({ status: "ready", sha256, lastUsedAt: sql`now()` })
      .where(and(eq(files.id, f.id), eq(files.status, "pending")))
      .returning({ id: files.id });
    if (done.length === 0) return null;
    await audit(tx, userId, "file.upload", "files", f.id, ip);
    return { fileId: f.id, dropKey: false };
  });
  if (!r) return { ok: false, reason: "not_found" };
  if (r.dropKey) await deleteObject(f.key);
  return { ok: true, fileId: r.fileId };
}

/** Mark a ready file of the user's as used now (retention counts from its last use). */
async function useFile(tx: Tx, userId: string, fileId: string, kind: FileKind) {
  const [f] = await tx
    .update(files)
    .set({ lastUsedAt: sql`now()` })
    .where(and(eq(files.id, fileId), eq(files.ownerId, userId), eq(files.kind, kind), eq(files.status, "ready")))
    .returning({ id: files.id, fileName: files.fileName });
  return f ?? null;
}

/**
 * A new list from one of the user's ready gallery PDFs. It starts with the user's slip
 * defaults (settings), then keeps its own copy. null for an unknown file, another user's,
 * an image, or one still pending, alike.
 *
 * When another of the user's lists on the same PDF passed its check, its boxes are copied:
 * same file, same boxes, so the new list is ready to print without a scan.
 */
export async function createList(userId: string, input: NewList, ip?: string | null): Promise<string | null> {
  const { fileId, fileName, ...meta } = input;
  return withUser(userId, async (tx) => {
    const file = await useFile(tx, userId, fileId, "pdf");
    if (!file) return null;
    const [defaults] = await tx
      .select({
        slipLine1: userSettings.slipLine1,
        slipLine2: userSettings.slipLine2,
        slipFooter: userSettings.slipFooter,
        perPage: userSettings.perPage,
        textStyle: userSettings.textStyle,
      })
      .from(userSettings)
      .where(eq(userSettings.ownerId, userId))
      .limit(1);
    const [row] = await tx
      .insert(voterDocuments)
      .values({ ownerId: userId, ...(defaults ?? DEFAULT_SLIP_TEXT), ...meta, fileId: file.id, fileName: fileName || file.fileName, status: "uploaded" })
      .returning({ id: voterDocuments.id });
    await audit(tx, userId, "document.create", "voter_documents", row.id, ip);

    const [scanned] = await tx
      .select({ id: voterDocuments.id, pageCount: voterDocuments.pageCount, expectedCount: voterDocuments.expectedCount })
      .from(voterDocuments)
      .where(and(eq(voterDocuments.ownerId, userId), eq(voterDocuments.fileId, file.id), eq(voterDocuments.status, "ocr_done")))
      .orderBy(desc(voterDocuments.createdAt))
      .limit(1);
    if (scanned) {
      await tx.execute(sql`
        insert into voters (owner_id, document_id, serial_no, read_serial, page_no, bbox)
        select owner_id, ${row.id}, serial_no, read_serial, page_no, bbox from voters
        where document_id = ${scanned.id} and owner_id = ${userId}`);
      await tx
        .update(voterDocuments)
        .set({ status: "ocr_done", pageCount: scanned.pageCount, expectedCount: scanned.expectedCount })
        .where(eq(voterDocuments.id, row.id));
      await audit(tx, userId, "scan.copied", "voter_documents", row.id, ip);
    }
    return row.id;
  });
}

/**
 * Set a list's poster to one of the user's ready gallery images, or take it off (null).
 * The image stays in the gallery either way. false for an unknown list or image, alike.
 */
export async function setListPoster(userId: string, documentId: string, fileId: string | null, ip?: string | null): Promise<boolean> {
  return withUser(userId, async (tx) => {
    if (fileId && !(await useFile(tx, userId, fileId, "image"))) return false;
    const done = await tx
      .update(voterDocuments)
      .set({ posterFileId: fileId })
      .where(and(eq(voterDocuments.id, documentId), eq(voterDocuments.ownerId, userId)))
      .returning({ id: voterDocuments.id });
    if (done.length === 0) return false;
    await audit(tx, userId, fileId ? "poster.set" : "poster.remove", "voter_documents", documentId, ip);
    return true;
  });
}
