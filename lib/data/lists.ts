import "server-only";
import { and, count, desc, eq, ne, sql } from "drizzle-orm";
import { audit } from "@/lib/audit";
import { voterDocuments } from "@/lib/db/schema";
import { withNoTenant, withUser } from "@/lib/db/tenant";
import { deleteObject, presignGet } from "@/lib/r2";
import { clampPage, offsetOf, type Paging } from "@/lib/pagination";
import type { ListDetails } from "@/lib/validation/slip";

const POSTER_URL_TTL = 300;

const own = (userId: string, documentId: string) =>
  and(eq(voterDocuments.id, documentId), eq(voterDocuments.ownerId, userId), ne(voterDocuments.status, "pending"));

export type ListDetailsView = ListDetails & {
  id: string;
  fileName: string | null;
  gender: "male" | "female";
  qrCode: string;
  /** Short-lived presigned GET of the poster, or null when the list has none. */
  posterUrl: string | null;
};

/** One of the user's own (fully uploaded) lists; null for unknown and other users' ids alike. */
export async function getListDetails(userId: string, documentId: string): Promise<ListDetailsView | null> {
  const [row] = await withUser(userId, (tx) =>
    tx
      .select({
        id: voterDocuments.id,
        fileName: voterDocuments.fileName,
        gender: voterDocuments.gender,
        centerName: voterDocuments.centerName,
        areaName: voterDocuments.areaName,
        wardNo: voterDocuments.wardNo,
        slipLine1: voterDocuments.slipLine1,
        slipLine2: voterDocuments.slipLine2,
        slipFooter: voterDocuments.slipFooter,
        perPage: voterDocuments.perPage,
        posterKey: voterDocuments.posterKey,
        qrCode: voterDocuments.qrCode,
      })
      .from(voterDocuments)
      .where(own(userId, documentId))
      .limit(1),
  );
  if (!row) return null;
  const { posterKey, ...rest } = row;
  return { ...rest, posterUrl: posterKey ? await presignGet(posterKey, POSTER_URL_TTL) : null };
}

/** Save a list's typed details. `input` must already be Zod-validated. */
export async function updateListDetails(userId: string, documentId: string, input: ListDetails, ip?: string | null) {
  return withUser(userId, async (tx) => {
    const done = await tx
      .update(voterDocuments)
      .set(input)
      .where(own(userId, documentId))
      .returning({ id: voterDocuments.id });
    if (done.length === 0) return false;
    await audit(tx, userId, "document.details_update", "voter_documents", documentId, ip);
    return true;
  });
}

/** Take the poster off a list (the QR page then shows "no preview"). */
export async function removePoster(userId: string, documentId: string, ip?: string | null) {
  const oldKey = await withUser(userId, async (tx) => {
    const [doc] = await tx
      .select({ key: voterDocuments.posterKey })
      .from(voterDocuments)
      .where(own(userId, documentId))
      .for("update")
      .limit(1);
    if (!doc) return undefined;
    if (!doc.key) return null;
    await tx.update(voterDocuments).set({ posterKey: null }).where(eq(voterDocuments.id, documentId));
    await audit(tx, userId, "poster.remove", "voter_documents", documentId, ip);
    return doc.key;
  });
  if (oldKey) await deleteObject(oldKey);
  return oldKey !== undefined;
}

export type PublicPoster = { found: false } | { found: true; posterUrl: string | null };

/**
 * The public QR page (/p/<code>), no sign-in. Goes through poster_for_code() (migration
 * 0013), which only ever returns the poster key for that one exact code.
 */
export async function posterForCode(code: string): Promise<PublicPoster> {
  const rows = (await withNoTenant((tx) =>
    tx.execute(sql`select poster_key from poster_for_code(${code})`),
  )) as unknown as { poster_key: string | null }[];
  if (rows.length === 0) return { found: false };
  const key = rows[0].poster_key;
  return { found: true, posterUrl: key ? await presignGet(key, POSTER_URL_TTL) : null };
}

export type HomeRow = {
  id: string;
  fileName: string | null;
  centerName: string | null;
  areaName: string | null;
  wardNo: number | null;
  gender: "male" | "female";
  perPage: 4 | 6;
  status: (typeof voterDocuments.$inferSelect)["status"];
  /** Why the list's check failed (status 'failed'). */
  problem: string | null;
  voterCount: number;
};

/** One page of the user's (fully uploaded) lists for the home table, newest first. */
export async function listHomeRows(userId: string, paging: Paging): Promise<{ rows: HomeRow[]; total: number; page: number }> {
  const where = and(eq(voterDocuments.ownerId, userId), ne(voterDocuments.status, "pending"));
  return withUser(userId, async (tx) => {
    const [{ total }] = await tx.select({ total: count() }).from(voterDocuments).where(where);
    const p = clampPage(paging, total);
    const rows = await tx
      .select({
        id: voterDocuments.id,
        fileName: voterDocuments.fileName,
        centerName: voterDocuments.centerName,
        areaName: voterDocuments.areaName,
        wardNo: voterDocuments.wardNo,
        gender: voterDocuments.gender,
        perPage: voterDocuments.perPage,
        status: voterDocuments.status,
        problem: voterDocuments.problem,
        voterCount: sql<number>`(select count(*)::int from voters v where v.document_id = voter_documents.id)`,
      })
      .from(voterDocuments)
      .where(where)
      .orderBy(desc(voterDocuments.createdAt), desc(voterDocuments.id))
      .limit(p.size)
      .offset(offsetOf(p));
    return { rows, total, page: p.page };
  });
}
