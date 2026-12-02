import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { audit } from "@/lib/audit";
import { voterDocuments } from "@/lib/db/schema";
import { withUser } from "@/lib/db/tenant";
import { deletePrefix } from "@/lib/r2";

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
 * Delete lists: their slip PDFs first, then the rows (voters, jobs cascade), one audit entry each.
 * The voter-list PDF and poster stay in the gallery (migration 0016) for other lists; cleanup
 * removes them once nothing uses them.
 * Ids that are unknown or belong to another user are skipped silently (no probing);
 * the return value is how many of the caller's own lists were deleted.
 */
export async function deleteDocuments(userId: string, documentIds: string[], ip?: string | null): Promise<number> {
  const ids = [...new Set(documentIds)];
  if (ids.length === 0) return 0;
  const docs = await withUser(userId, (tx) =>
    tx
      .select({ id: voterDocuments.id })
      .from(voterDocuments)
      .where(and(inArray(voterDocuments.id, ids), eq(voterDocuments.ownerId, userId))),
  );
  if (docs.length === 0) return 0;

  // The slip PDFs; idempotent: missing objects are fine.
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
