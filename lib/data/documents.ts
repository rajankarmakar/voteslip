import "server-only";
import { and, count, desc, eq, ilike, inArray, or, type SQL } from "drizzle-orm";
import { clampPage, DEFAULT_PAGE_SIZE, offsetOf } from "@/lib/pagination";
import { audit } from "@/lib/audit";
import { voterDocuments, voters } from "@/lib/db/schema";
import { withUser } from "@/lib/db/tenant";
import { deleteObjects, deletePrefix } from "@/lib/r2";
import type { DocumentFilters } from "@/lib/validation/documents";


export type DocumentRow = {
  id: string;
  fileName: string | null;
  wardNo: number | null;
  areaName: string | null;
  areaNo: string | null;
  gender: "male" | "female";
  pageCount: number | null;
  status: (typeof voterDocuments.$inferSelect)["status"];
  voterCount: number;
  createdAt: Date;
};

/** Escape LIKE wildcards so user input is matched literally. */
function likeLiteral(s: string) {
  return `%${s.replace(/[\\%_]/g, (c) => "\\" + c)}%`;
}

/** One page of the user's lists, newest first, plus the total matching the filters. */
export async function listDocuments(userId: string, f: DocumentFilters, size = DEFAULT_PAGE_SIZE) {
  const where: SQL[] = [eq(voterDocuments.ownerId, userId)];
  if (f.ward) where.push(eq(voterDocuments.wardNo, f.ward));
  if (f.gender) where.push(eq(voterDocuments.gender, f.gender));
  if (f.status) where.push(eq(voterDocuments.status, f.status));
  if (f.q) {
    const pat = likeLiteral(f.q);
    where.push(
      or(ilike(voterDocuments.fileName, pat), ilike(voterDocuments.areaName, pat), ilike(voterDocuments.areaNo, pat))!,
    );
  }

  return withUser(userId, async (tx) => {
    const [{ total }] = await tx.select({ total: count() }).from(voterDocuments).where(and(...where));
    const paging = clampPage({ page: f.page, size }, total);
    const rows = await tx
      .select({
        id: voterDocuments.id,
        fileName: voterDocuments.fileName,
        wardNo: voterDocuments.wardNo,
        areaName: voterDocuments.areaName,
        areaNo: voterDocuments.areaNo,
        gender: voterDocuments.gender,
        pageCount: voterDocuments.pageCount,
        status: voterDocuments.status,
        voterCount: count(voters.id),
        createdAt: voterDocuments.createdAt,
      })
      .from(voterDocuments)
      .leftJoin(voters, eq(voters.documentId, voterDocuments.id))
      .where(and(...where))
      .groupBy(voterDocuments.id)
      .orderBy(desc(voterDocuments.createdAt), desc(voterDocuments.id))
      .limit(paging.size)
      .offset(offsetOf(paging));
    return { rows: rows as DocumentRow[], total, page: paging.page };
  });
}

/** Wards the user actually has, for the filter dropdown. */
export async function listWards(userId: string): Promise<number[]> {
  const rows = await withUser(userId, (tx) =>
    tx
      .selectDistinct({ ward: voterDocuments.wardNo })
      .from(voterDocuments)
      .where(eq(voterDocuments.ownerId, userId))
      .orderBy(voterDocuments.wardNo),
  );
  return rows.map((r) => r.ward).filter((w): w is number => w != null);
}

/**
 * Delete lists: the stored PDFs and posters first, then the rows (voters cascade), one audit entry each.
 * Ids that are unknown or belong to another user are skipped silently (no probing);
 * the return value is how many of the caller's own lists were deleted.
 */
export async function deleteDocuments(userId: string, documentIds: string[], ip?: string | null): Promise<number> {
  const ids = [...new Set(documentIds)];
  if (ids.length === 0) return 0;
  const docs = await withUser(userId, (tx) =>
    tx
      .select({ id: voterDocuments.id, key: voterDocuments.r2Key, poster: voterDocuments.posterKey })
      .from(voterDocuments)
      .where(and(inArray(voterDocuments.id, ids), eq(voterDocuments.ownerId, userId))),
  );
  if (docs.length === 0) return 0;

  // The PDFs, posters and slip PDFs; idempotent: missing objects are fine.
  await deleteObjects(docs.flatMap((d) => (d.poster ? [d.key, d.poster] : [d.key])));
  await Promise.all(docs.map((d) => deletePrefix(`u/${userId}/slips/${d.id}/`)));
  return withUser(userId, async (tx) => {
    const deleted = await tx
      .delete(voterDocuments)
      .where(and(inArray(voterDocuments.id, docs.map((d) => d.id)), eq(voterDocuments.ownerId, userId)))
      .returning({ id: voterDocuments.id });
    for (const d of deleted) await audit(tx, userId, "document.delete", "voter_documents", d.id, ip);
    return deleted.length;
  });
}

/** Delete one list. false for unknown ids and other users' ids alike. */
export async function deleteDocument(userId: string, documentId: string, ip?: string | null): Promise<boolean> {
  return (await deleteDocuments(userId, [documentId], ip)) === 1;
}
