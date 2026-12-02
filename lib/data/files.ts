import "server-only";
import { and, desc, eq, sql } from "drizzle-orm";
import { audit } from "@/lib/audit";
import { files, type FileKind } from "@/lib/db/schema";
import { withUser } from "@/lib/db/tenant";
import { deleteObject, presignGet } from "@/lib/r2";

// The gallery's own views (migration 0016): what the picker shows, and deleting a file.
// Uploading and using files is lib/uploads.

const THUMB_TTL = 300;
const GALLERY_LIMIT = 100;

export type GalleryItem = {
  id: string;
  fileName: string | null;
  sizeBytes: number | null;
  createdAt: Date;
  lastUsedAt: Date;
  /** How many lists use it (as their PDF, or as their poster). */
  lists: number;
  /** A PDF: a list on it passed its check, so a new list needs no scan. */
  scanned: boolean;
  /** An image: a 5-minute link for the thumbnail. */
  url: string | null;
};

/** The user's ready files of one kind, most recently used first. The storage key never leaves. */
export async function listGallery(userId: string, kind: FileKind): Promise<GalleryItem[]> {
  const rows = await withUser(userId, (tx) =>
    tx
      .select({
        id: files.id,
        key: files.r2Key,
        fileName: files.fileName,
        sizeBytes: files.sizeBytes,
        createdAt: files.createdAt,
        lastUsedAt: files.lastUsedAt,
        lists: sql<number>`(select count(*)::int from voter_documents d
          where d.owner_id = ${userId} and (d.file_id = files.id or d.poster_file_id = files.id))`,
        scanned: sql<boolean>`exists (select 1 from voter_documents d
          where d.owner_id = ${userId} and d.file_id = files.id and d.status = 'ocr_done')`,
      })
      .from(files)
      .where(and(eq(files.ownerId, userId), eq(files.kind, kind), eq(files.status, "ready")))
      .orderBy(desc(files.lastUsedAt), desc(files.id))
      .limit(GALLERY_LIMIT),
  );
  return Promise.all(
    rows.map(async ({ key, ...r }) => ({ ...r, url: kind === "image" ? await presignGet(key, THUMB_TTL) : null })),
  );
}

export type DeleteFileResult = { ok: true } | { ok: false; reason: "not_found" | "in_use"; lists?: number };

/**
 * Delete one of the user's gallery files: the row, then the stored object. A PDF still used
 * by a list is refused (the list needs it to print); an image is taken off the lists that
 * use it (the picker asks first).
 */
export async function deleteFile(userId: string, fileId: string, ip?: string | null): Promise<DeleteFileResult> {
  const r = await withUser(userId, async (tx) => {
    const [f] = await tx
      .select({
        key: files.r2Key,
        kind: files.kind,
        lists: sql<number>`(select count(*)::int from voter_documents d where d.owner_id = ${userId} and d.file_id = files.id)`,
      })
      .from(files)
      .where(and(eq(files.id, fileId), eq(files.ownerId, userId)))
      .for("update")
      .limit(1);
    if (!f) return { ok: false as const, reason: "not_found" as const };
    if (f.kind === "pdf" && f.lists > 0) return { ok: false as const, reason: "in_use" as const, lists: f.lists };
    await tx.delete(files).where(and(eq(files.id, fileId), eq(files.ownerId, userId))); // posters: set null (FK)
    await audit(tx, userId, "file.delete", "files", fileId, ip);
    return { ok: true as const, key: f.key };
  });
  if (!r.ok) return r;
  await deleteObject(r.key);
  return { ok: true };
}
