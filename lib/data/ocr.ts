import "server-only";
import { and, eq, inArray, max, sql } from "drizzle-orm";
import { audit } from "@/lib/audit";
import { voterDocuments, voters } from "@/lib/db/schema";
import { withUser, type Tx } from "@/lib/db/tenant";
import { presignGet } from "@/lib/r2";
import type { SaveOcrPage } from "@/lib/validation/ocr";

const PROCESSABLE = ["uploaded", "processing", "ocr_done", "reviewed"] as const;

async function ownedDoc(tx: Tx, userId: string, documentId: string) {
  const [doc] = await tx
    .select({
      id: voterDocuments.id,
      key: voterDocuments.r2Key,
      status: voterDocuments.status,
      fileName: voterDocuments.fileName,
      areaName: voterDocuments.areaName,
      wardNo: voterDocuments.wardNo,
      gender: voterDocuments.gender,
      pageCount: voterDocuments.pageCount,
      expectedCount: voterDocuments.expectedCount,
    })
    .from(voterDocuments)
    .where(and(eq(voterDocuments.id, documentId), eq(voterDocuments.ownerId, userId)))
    .limit(1);
  return doc;
}

/** Everything the process screen needs. null = not found (or not yours). */
export async function getProcessContext(userId: string, documentId: string) {
  return withUser(userId, async (tx) => {
    const doc = await ownedDoc(tx, userId, documentId);
    if (!doc || !(PROCESSABLE as readonly string[]).includes(doc.status)) return null;
    const pages = await tx
      .select({ pageNo: voters.pageNo, n: sql<number>`count(*)::int`, last: max(voters.serialNo) })
      .from(voters)
      .where(and(eq(voters.documentId, doc.id), eq(voters.ownerId, userId)))
      .groupBy(voters.pageNo);
    return {
      // the storage key never reaches the browser
      doc: {
        id: doc.id,
        status: doc.status,
        fileName: doc.fileName,
        areaName: doc.areaName,
        wardNo: doc.wardNo,
        gender: doc.gender,
        pageCount: doc.pageCount,
        expectedCount: doc.expectedCount,
      },
      savedPages: pages.map((p) => p.pageNo),
      savedVoters: pages.reduce((s, p) => s + p.n, 0),
      lastSerial: pages.reduce((m, p) => Math.max(m, p.last ?? 0), 0),
    };
  });
}

/** Mark processing and hand out a short-lived GET for the user's own PDF. */
export async function startProcessing(userId: string, documentId: string, restart: boolean, ip?: string | null) {
  const doc = await withUser(userId, async (tx) => {
    const d = await ownedDoc(tx, userId, documentId);
    if (!d || !(PROCESSABLE as readonly string[]).includes(d.status)) return null;
    if (restart) await tx.delete(voters).where(and(eq(voters.documentId, d.id), eq(voters.ownerId, userId)));
    await tx.update(voterDocuments).set({ status: "processing" }).where(eq(voterDocuments.id, d.id));
    await audit(tx, userId, restart ? "ocr.restart" : "ocr.start", "voter_documents", d.id, ip);
    return d;
  });
  if (!doc) return null;
  return { pdfUrl: await presignGet(doc.key, 300) };
}

/** Replace one page's voters (idempotent per page). Input must already be Zod-validated. */
export async function saveOcrPage(userId: string, input: SaveOcrPage): Promise<boolean> {
  return withUser(userId, async (tx) => {
    const doc = await ownedDoc(tx, userId, input.documentId);
    if (!doc || doc.status !== "processing") return false;
    await tx
      .delete(voters)
      .where(and(eq(voters.documentId, doc.id), eq(voters.ownerId, userId), eq(voters.pageNo, input.pageNo)));
    if (input.voters.length) {
      // a serial already saved on another page is a conflict: drop the old row (re-run wins)
      await tx
        .delete(voters)
        .where(
          and(
            eq(voters.documentId, doc.id),
            eq(voters.ownerId, userId),
            inArray(
              voters.serialNo,
              input.voters.map((v) => v.serialNo),
            ),
          ),
        );
      await tx.insert(voters).values(
        input.voters.map((v) => ({
          ownerId: userId,
          documentId: doc.id,
          pageNo: input.pageNo,
          serialNo: v.serialNo,
          name: v.name,
          voterNo: v.voterNo,
          father: v.father,
          mother: v.mother,
          profession: v.profession,
          dob: v.dob,
          address: v.address,
          bbox: v.bbox,
          ocrConfidence: v.ocrConfidence,
          // a field the server had to drop (e.g. invalid voter no) always needs review
          needsReview: v.needsReview || v.voterNo == null || v.name == null,
          reviewReasons: [...new Set([...v.issues, ...(v.voterNo == null ? ["voter_no"] : []), ...(v.name == null ? ["name"] : [])])],
          reviewed: false,
        })),
      );
    }
    return true;
  });
}

export async function finishProcessing(
  userId: string,
  input: { documentId: string; pageCount: number; expectedCount: number | null },
  ip?: string | null,
) {
  return withUser(userId, async (tx) => {
    const doc = await ownedDoc(tx, userId, input.documentId);
    if (!doc || doc.status !== "processing") return null;
    await tx
      .update(voterDocuments)
      .set({ status: "ocr_done", pageCount: input.pageCount, expectedCount: input.expectedCount })
      .where(eq(voterDocuments.id, doc.id));
    const [counts] = await tx
      .select({
        found: sql<number>`count(*)::int`,
        flagged: sql<number>`count(*) filter (where ${voters.needsReview})::int`,
        serials: sql<number[]>`coalesce(array_agg(${voters.serialNo} order by ${voters.serialNo}), '{}')`,
      })
      .from(voters)
      .where(and(eq(voters.documentId, doc.id), eq(voters.ownerId, userId)));
    await audit(tx, userId, "ocr.finish", "voter_documents", doc.id, ip);
    return counts;
  });
}
