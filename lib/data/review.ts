import "server-only";
import { and, asc, eq, gt, sql } from "drizzle-orm";
import { audit } from "@/lib/audit";
import { voterDocuments, voters } from "@/lib/db/schema";
import { withUser } from "@/lib/db/tenant";
import { presignGet } from "@/lib/r2";
import type { VoterEdit } from "@/lib/validation/review";

const REVIEWABLE = ["ocr_done", "reviewed"] as const;
export const VOTER_PAGE = 500;

export type ReviewVoter = {
  id: string;
  serialNo: number;
  name: string | null;
  voterNo: string | null;
  father: string | null;
  mother: string | null;
  profession: string | null;
  dob: string | null;
  address: string | null;
  pageNo: number;
  bbox: { x: number; y: number; w: number; h: number };
  needsReview: boolean;
  reviewed: boolean;
  reviewReasons: string[];
};

const columns = {
  id: voters.id,
  serialNo: voters.serialNo,
  name: voters.name,
  voterNo: voters.voterNo,
  father: voters.father,
  mother: voters.mother,
  profession: voters.profession,
  dob: voters.dob,
  address: voters.address,
  pageNo: voters.pageNo,
  bbox: voters.bbox,
  needsReview: voters.needsReview,
  reviewed: voters.reviewed,
  reviewReasons: voters.reviewReasons,
};

async function reviewableDoc(userId: string, documentId: string) {
  return withUser(userId, async (tx) => {
    const [d] = await tx
      .select({
        id: voterDocuments.id,
        key: voterDocuments.r2Key,
        status: voterDocuments.status,
        wardNo: voterDocuments.wardNo,
        areaName: voterDocuments.areaName,
        gender: voterDocuments.gender,
        fileName: voterDocuments.fileName,
        expectedCount: voterDocuments.expectedCount,
      })
      .from(voterDocuments)
      .where(and(eq(voterDocuments.id, documentId), eq(voterDocuments.ownerId, userId)))
      .limit(1);
    return d && (REVIEWABLE as readonly string[]).includes(d.status) ? d : null;
  });
}

async function counts(userId: string, documentId: string) {
  const [c] = await withUser(userId, (tx) =>
    tx
      .select({
        total: sql<number>`count(*)::int`,
        flagged: sql<number>`count(*) filter (where ${voters.needsReview})::int`,
        reviewed: sql<number>`count(*) filter (where ${voters.reviewed})::int`,
      })
      .from(voters)
      .where(and(eq(voters.documentId, documentId), eq(voters.ownerId, userId))),
  );
  return c;
}

export async function getReviewSummary(userId: string, documentId: string) {
  const d = await reviewableDoc(userId, documentId);
  if (!d) return null;
  return {
    doc: {
      id: d.id,
      status: d.status,
      wardNo: d.wardNo,
      areaName: d.areaName,
      gender: d.gender,
      fileName: d.fileName,
      expectedCount: d.expectedCount,
    },
    ...(await counts(userId, d.id)),
  };
}

/** Keyset pagination by serial (spec §8). */
export async function listVoters(userId: string, documentId: string, afterSerial: number, onlyFlagged: boolean) {
  const d = await reviewableDoc(userId, documentId);
  if (!d) return null;
  const rows = await withUser(userId, (tx) =>
    tx
      .select(columns)
      .from(voters)
      .where(
        and(
          eq(voters.documentId, d.id),
          eq(voters.ownerId, userId),
          gt(voters.serialNo, afterSerial),
          onlyFlagged ? eq(voters.needsReview, true) : undefined,
        ),
      )
      .orderBy(asc(voters.serialNo))
      .limit(VOTER_PAGE + 1),
  );
  return { rows: rows.slice(0, VOTER_PAGE) as ReviewVoter[], hasMore: rows.length > VOTER_PAGE };
}

/** Save a reviewer's correction: the row is then reviewed and no longer flagged. */
export async function updateVoter(userId: string, input: VoterEdit, ip?: string | null): Promise<ReviewVoter | null> {
  const d = await reviewableDoc(userId, input.documentId);
  if (!d) return null;
  return withUser(userId, async (tx) => {
    const [row] = await tx
      .update(voters)
      .set({
        name: input.name,
        voterNo: input.voterNo,
        father: input.father,
        mother: input.mother,
        profession: input.profession,
        dob: input.dob,
        address: input.address,
        needsReview: false,
        reviewed: true,
        reviewReasons: [],
      })
      .where(and(eq(voters.id, input.voterId), eq(voters.documentId, d.id), eq(voters.ownerId, userId)))
      .returning(columns);
    if (!row) return null;
    await audit(tx, userId, "voter.update", "voters", row.id, ip); // id only, never voter data
    return row as ReviewVoter;
  });
}

/**
 * "সব নিশ্চিত করুন": mark every unflagged row reviewed. The document becomes
 * 'reviewed' only when no flagged rows remain.
 */
export async function confirmDocument(userId: string, documentId: string, ip?: string | null) {
  const d = await reviewableDoc(userId, documentId);
  if (!d) return null;
  return withUser(userId, async (tx) => {
    await tx
      .update(voters)
      .set({ reviewed: true })
      .where(and(eq(voters.documentId, d.id), eq(voters.ownerId, userId), eq(voters.needsReview, false)));
    const [{ flagged }] = await tx
      .select({ flagged: sql<number>`count(*) filter (where ${voters.needsReview})::int` })
      .from(voters)
      .where(and(eq(voters.documentId, d.id), eq(voters.ownerId, userId)));
    if (flagged === 0) {
      await tx.update(voterDocuments).set({ status: "reviewed" }).where(eq(voterDocuments.id, d.id));
    }
    await audit(tx, userId, "document.confirm", "voter_documents", d.id, ip);
    return { flagged, status: flagged === 0 ? ("reviewed" as const) : d.status };
  });
}

/** Short-lived GET for the user's own PDF, to re-render source crops in the browser. */
export async function reviewPdfUrl(userId: string, documentId: string) {
  const d = await reviewableDoc(userId, documentId);
  return d ? presignGet(d.key, 300) : null;
}
