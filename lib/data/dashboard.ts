import "server-only";
import { and, count, desc, eq, sum } from "drizzle-orm";
import { candidates, exportLog, voterDocuments, voters } from "@/lib/db/schema";
import { withUser } from "@/lib/db/tenant";
import { clampPage, offsetOf, type Paging } from "@/lib/pagination";

export type DashboardData = {
  documents: number;
  voters: number;
  needsReview: number;
  slipsPrinted: number;
  candidates: number;
  recent: {
    id: string;
    wardNo: number | null;
    areaName: string | null;
    gender: "male" | "female";
    status: "pending" | "uploaded" | "processing" | "ocr_done" | "reviewed";
    voterCount: number;
  }[];
  /** Page of `recent` actually shown (clamped to the last page). */
  recentPage: number;
};

/** All counts are the user's own: RLS scopes rows, owner_id filters use the indexes. */
export async function getDashboard(userId: string, recentPaging: Paging = { page: 1, size: 10 }): Promise<DashboardData> {
  return withUser(userId, async (tx) => {
    const [docs] = await tx.select({ n: count() }).from(voterDocuments).where(eq(voterDocuments.ownerId, userId));
    const paging = clampPage(recentPaging, docs.n);
    const [[vs], [review], [slips], [cands], recent] = await Promise.all([
      tx.select({ n: count() }).from(voters).where(eq(voters.ownerId, userId)),
      tx
        .select({ n: count() })
        .from(voters)
        .where(and(eq(voters.ownerId, userId), eq(voters.needsReview, true), eq(voters.reviewed, false))),
      tx.select({ n: sum(exportLog.voterCount).mapWith(Number) }).from(exportLog).where(eq(exportLog.ownerId, userId)),
      tx.select({ n: count() }).from(candidates).where(eq(candidates.ownerId, userId)),
      tx
        .select({
          id: voterDocuments.id,
          wardNo: voterDocuments.wardNo,
          areaName: voterDocuments.areaName,
          gender: voterDocuments.gender,
          status: voterDocuments.status,
          voterCount: count(voters.id),
        })
        .from(voterDocuments)
        .leftJoin(voters, eq(voters.documentId, voterDocuments.id))
        .where(eq(voterDocuments.ownerId, userId))
        .groupBy(voterDocuments.id)
        .orderBy(desc(voterDocuments.createdAt), desc(voterDocuments.id))
        .limit(paging.size)
        .offset(offsetOf(paging)),
    ]);
    return {
      documents: docs.n,
      voters: vs.n,
      needsReview: review.n,
      slipsPrinted: slips.n ?? 0,
      candidates: cands.n,
      recent,
      recentPage: paging.page,
    };
  });
}
