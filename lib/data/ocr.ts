import "server-only";
import { and, eq, inArray, max, sql } from "drizzle-orm";
import { audit } from "@/lib/audit";
import { files, voterDocuments, voters } from "@/lib/db/schema";
import { withUser, type Tx } from "@/lib/db/tenant";
import { deleteObjects, presignGet } from "@/lib/r2";
import { dropSlipJobOf } from "@/lib/data/slips";
import { describeProblems, verifyList } from "@/lib/ocr/verify";
import type { FinishOcr, SaveOcrPage } from "@/lib/validation/ocr";

const PROCESSABLE = ["uploaded", "processing", "ocr_done", "reviewed", "failed"] as const;

async function ownedDoc(tx: Tx, userId: string, documentId: string) {
  const [doc] = await tx
    .select({
      id: voterDocuments.id,
      key: files.r2Key,
      status: voterDocuments.status,
      fileName: voterDocuments.fileName,
      areaName: voterDocuments.areaName,
      wardNo: voterDocuments.wardNo,
      gender: voterDocuments.gender,
      pageCount: voterDocuments.pageCount,
      expectedCount: voterDocuments.expectedCount,
      problem: voterDocuments.problem,
    })
    .from(voterDocuments)
    .innerJoin(files, and(eq(files.id, voterDocuments.fileId), eq(files.ownerId, userId)))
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
        problem: doc.problem,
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
    // The boxes are about to change: the list's slip PDFs go with the old ones.
    const slipKeys = await dropSlipJobOf(tx, userId, d.id);
    if (restart) await tx.delete(voters).where(and(eq(voters.documentId, d.id), eq(voters.ownerId, userId)));
    await tx.update(voterDocuments).set({ status: "processing", problem: null }).where(eq(voterDocuments.id, d.id));
    await audit(tx, userId, restart ? "ocr.restart" : "ocr.start", "voter_documents", d.id, ip);
    return { ...d, slipKeys };
  });
  if (!doc) return null;
  if (doc.slipKeys.length) await deleteObjects(doc.slipKeys);
  return { pdfUrl: await presignGet(doc.key, 300) };
}

/** Replace one page's boxes (idempotent per page). Input must already be Zod-validated. */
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
          readSerial: v.readSerial,
          migrated: v.migrated,
          bbox: v.bbox,
        })),
      );
    }
    return true;
  });
}

/**
 * End of a scan: the server checks the stored boxes itself (lib/ocr/verify): order, count
 * against the cover total, page layout. A list that passes is 'ocr_done' (ready to print);
 * one that does not is 'failed' with the reason, and is never printed. When it passes, its
 * "মাইগ্রেট হয়েছে" boxes are dropped and the voters numbered 1..n again: printing, previews
 * and counts only ever see voters.
 */
export async function finishProcessing(userId: string, input: FinishOcr, ip?: string | null) {
  return withUser(userId, async (tx) => {
    const doc = await ownedDoc(tx, userId, input.documentId);
    if (!doc || doc.status !== "processing") return null;
    const rows = await tx
      .select({ serialNo: voters.serialNo, readSerial: voters.readSerial, pageNo: voters.pageNo, migrated: voters.migrated })
      .from(voters)
      .where(and(eq(voters.documentId, doc.id), eq(voters.ownerId, userId)))
      .orderBy(voters.serialNo);
    const verdict = verifyList(rows, { expectedCount: input.expectedCount, suspiciousPages: input.suspiciousPages });
    const problem = verdict.ok ? null : describeProblems(verdict.problems);
    const found = rows.filter((r) => !r.migrated).length;
    if (verdict.ok && found < rows.length) {
      await tx.delete(voters).where(and(eq(voters.documentId, doc.id), eq(voters.ownerId, userId), eq(voters.migrated, true)));
      // two steps: (document, serial) is unique, so the new numbers go past the old ones first
      await tx.execute(sql`
        update voters v set serial_no = 1000000 + r.n
        from (select id, row_number() over (order by serial_no) as n from voters
              where document_id = ${doc.id} and owner_id = ${userId}) r
        where v.id = r.id`);
      await tx.execute(sql`update voters set serial_no = serial_no - 1000000 where document_id = ${doc.id} and owner_id = ${userId}`);
    }
    await tx
      .update(voterDocuments)
      .set({ status: verdict.ok ? "ocr_done" : "failed", problem, pageCount: input.pageCount, expectedCount: input.expectedCount })
      .where(eq(voterDocuments.id, doc.id));
    await audit(tx, userId, verdict.ok ? "scan.ok" : "scan.failed", "voter_documents", doc.id, ip);
    return { passed: verdict.ok, found, expected: input.expectedCount, misreads: verdict.misreads, problem };
  });
}
