import "server-only";
import { and, count, desc, eq, ilike, or, type SQL } from "drizzle-orm";
import { clampPage, DEFAULT_PAGE_SIZE, offsetOf } from "@/lib/pagination";
import { audit } from "@/lib/audit";
import { voterDocuments, voters } from "@/lib/db/schema";
import { withUser } from "@/lib/db/tenant";
import { deleteObject } from "@/lib/r2";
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
 * Delete one list: the stored PDF first, then the row (voters cascade).
 * Returns false for unknown ids and other users' ids alike (no probing).
 */
export async function deleteDocument(userId: string, documentId: string, ip?: string | null): Promise<boolean> {
  const doc = await withUser(userId, async (tx) => {
    const [row] = await tx
      .select({ id: voterDocuments.id, key: voterDocuments.r2Key })
      .from(voterDocuments)
      .where(and(eq(voterDocuments.id, documentId), eq(voterDocuments.ownerId, userId)))
      .limit(1);
    return row;
  });
  if (!doc) return false;

  await deleteObject(doc.key); // idempotent: missing objects are fine
  await withUser(userId, async (tx) => {
    await tx.delete(voterDocuments).where(eq(voterDocuments.id, doc.id));
    await audit(tx, userId, "document.delete", "voter_documents", doc.id, ip);
  });
  return true;
}
