import "server-only";
import { and, asc, count, desc, eq, ilike, sql, type SQL } from "drizzle-orm";
import { audit } from "@/lib/audit";
import { files, type FileKind } from "@/lib/db/schema";
import { withUser } from "@/lib/db/tenant";
import { likeLiteral } from "@/lib/data/lists";
import { clampPage, offsetOf, type Paging } from "@/lib/pagination";
import { deleteObject, presignGet } from "@/lib/r2";
import type { MediaFilters } from "@/lib/validation/media";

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

/** The user's ready files of one kind (or the one with `id`), most recently used first. */
async function galleryRows(userId: string, kind: FileKind, id?: string): Promise<GalleryItem[]> {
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
      .where(and(eq(files.ownerId, userId), eq(files.kind, kind), eq(files.status, "ready"), id ? eq(files.id, id) : undefined))
      .orderBy(desc(files.lastUsedAt), desc(files.id))
      .limit(id ? 1 : GALLERY_LIMIT),
  );
  return Promise.all(
    rows.map(async ({ key, ...r }) => ({ ...r, url: kind === "image" ? await presignGet(key, THUMB_TTL) : null })),
  );
}

/** The picker's list: the user's ready files of one kind. The storage key never leaves. */
export function listGallery(userId: string, kind: FileKind): Promise<GalleryItem[]> {
  return galleryRows(userId, kind);
}

/** One of the user's own ready files of that kind ("স্লিপে ব্যবহার" on the media page); null otherwise. */
export async function getGalleryFile(userId: string, kind: FileKind, id: string): Promise<GalleryItem | null> {
  return (await galleryRows(userId, kind, id))[0] ?? null;
}

export type MediaItem = {
  id: string;
  kind: FileKind;
  fileName: string | null;
  sizeBytes: number | null;
  createdAt: Date;
  /** How many lists use it (as their PDF, or as their poster). */
  lists: number;
  /** A PDF: a list on it passed its check (a new list needs no scan). */
  scanned: boolean;
  /** A PDF: voters found by that check; null when none passed. */
  voters: number | null;
  /** A PDF: a check on it failed and none passed. */
  failed: boolean;
  /** An image: a 5-minute link for the thumbnail. */
  url: string | null;
};

export type MediaPage = { rows: MediaItem[]; total: number; page: number; counts: Record<FileKind | "all", number> };

// Correlated sub-queries name the outer table in full (see lib/data/lists).
const usedBy = sql<number>`(select count(*)::int from voter_documents d
  where d.owner_id = files.owner_id and (d.file_id = files.id or d.poster_file_id = files.id))`;
const scannedVoters = sql<number | null>`(select max((select count(*)::int from voters v where v.document_id = d.id))
  from voter_documents d where d.owner_id = files.owner_id and d.file_id = files.id and d.status = 'ocr_done')`;
const anyFailed = sql<boolean>`exists (select 1 from voter_documents d
  where d.owner_id = files.owner_id and d.file_id = files.id and d.status = 'failed')`;

/**
 * One page of the user's ready gallery files for the media page: of one kind or all, searched
 * by name and sorted as the URL says, plus how many match each kind (for the tabs).
 */
export async function listMedia(userId: string, paging: Paging, f: MediaFilters): Promise<MediaPage> {
  const base: SQL[] = [eq(files.ownerId, userId), eq(files.status, "ready")];
  if (f.q) base.push(ilike(files.fileName, likeLiteral(f.q)));
  const where = f.t ? and(...base, eq(files.kind, f.t)) : and(...base);
  const order = {
    new: [desc(files.createdAt)],
    old: [asc(files.createdAt)],
    name: [asc(sql`lower(coalesce(${files.fileName}, ''))`)],
    size: [sql`${files.sizeBytes} desc nulls last`],
    used: [desc(usedBy), desc(files.lastUsedAt)],
  }[f.sort];

  const r = await withUser(userId, async (tx) => {
    const byKind = await tx
      .select({ kind: files.kind, n: count() })
      .from(files)
      .where(and(...base))
      .groupBy(files.kind);
    const counts: MediaPage["counts"] = { all: 0, pdf: 0, image: 0 };
    for (const k of byKind) {
      counts[k.kind] += k.n;
      counts.all += k.n;
    }
    const total = f.t ? counts[f.t] : counts.all;
    const p = clampPage(paging, total);
    const rows = await tx
      .select({
        id: files.id,
        key: files.r2Key,
        kind: files.kind,
        fileName: files.fileName,
        sizeBytes: files.sizeBytes,
        createdAt: files.createdAt,
        lists: usedBy,
        voters: scannedVoters,
        failed: anyFailed,
      })
      .from(files)
      .where(where)
      .orderBy(...order, desc(files.id))
      .limit(p.size)
      .offset(offsetOf(p));
    return { rows, total, page: p.page, counts };
  });
  const rows = await Promise.all(
    r.rows.map(async ({ key, voters, failed, ...x }) => ({
      ...x,
      scanned: voters !== null,
      voters,
      failed: voters === null && failed,
      url: x.kind === "image" ? await presignGet(key, THUMB_TTL) : null,
    })),
  );
  return { ...r, rows };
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
