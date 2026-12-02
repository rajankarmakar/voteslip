import "server-only";
import { createHash } from "node:crypto";
import { and, asc, eq, sql } from "drizzle-orm";
import { audit } from "@/lib/audit";
import { slipJobs, slipParts, userSettings, voterDocuments, voters, type JobSpec } from "@/lib/db/schema";
import { withUser, type Tx } from "@/lib/db/tenant";
import { deleteObjects, presignGet } from "@/lib/r2";
import { partsFor } from "@/lib/slips/order";

// A list's slip PDFs (migration 0014). Asking makes a job (or reuses the one whose settings
// still match); workers (lib/slips/worker.ts) make its parts; the user downloads each part.

const DOWNLOAD_TTL = 300;

/** Where a part's PDF is stored. One folder per list, so cleanup can drop them all at once. */
export function slipPartKey(ownerId: string, documentId: string, jobId: string, part: number): string {
  if (!/^[A-Za-z0-9_]+$/.test(ownerId)) throw new Error("invalid owner id");
  return `u/${ownerId}/slips/${documentId}/${jobId}/part-${String(part + 1).padStart(3, "0")}.pdf`;
}

/** The public QR address printed on every slip of a list. */
export function qrUrlFor(code: string): string {
  const origin = process.env.APP_ORIGIN;
  if (!origin) throw new Error("APP_ORIGIN is not set (needed for the slip QR code)");
  return `${new URL(origin).origin}/p/${code}`;
}

/** Same list, same settings, same scan → same fingerprint, so the PDFs are reused. */
export function fingerprint(spec: JobSpec, sourceKey: string, total: number): string {
  const canon = JSON.stringify([spec.perPage, spec.text, spec.qrUrl, spec.posterKey, sourceKey, total]);
  return createHash("sha256").update(canon).digest("hex");
}

type Current = { spec: JobSpec; fingerprint: string; total: number };

/**
 * What the list would print now, or null when it cannot be printed (not yours, not scanned,
 * or failed its check). `lock` holds the list row until the transaction ends.
 */
async function current(tx: Tx, userId: string, documentId: string, lock = false): Promise<Current | null> {
  const q = tx
    .select({
      status: voterDocuments.status,
      r2Key: voterDocuments.r2Key,
      perPage: voterDocuments.perPage,
      line1: voterDocuments.slipLine1,
      line2: voterDocuments.slipLine2,
      footer: voterDocuments.slipFooter,
      centerName: voterDocuments.centerName,
      areaName: voterDocuments.areaName,
      wardNo: voterDocuments.wardNo,
      posterKey: voterDocuments.posterKey,
      qrCode: voterDocuments.qrCode,
    })
    .from(voterDocuments)
    .where(and(eq(voterDocuments.id, documentId), eq(voterDocuments.ownerId, userId)))
    .limit(1);
  const [doc] = lock ? await q.for("update") : await q;
  if (!doc || doc.status !== "ocr_done") return null;
  const [s] = await tx.select({ digits: userSettings.digits }).from(userSettings).where(eq(userSettings.ownerId, userId));
  const [{ total }] = await tx
    .select({ total: sql<number>`count(*)::int` })
    .from(voters)
    .where(and(eq(voters.documentId, documentId), eq(voters.ownerId, userId)));
  if (total === 0) return null;
  const spec: JobSpec = {
    perPage: doc.perPage,
    text: {
      line1: doc.line1,
      line2: doc.line2,
      footer: doc.footer,
      centerName: doc.centerName,
      areaName: doc.areaName,
      wardNo: doc.wardNo,
      digits: s?.digits ?? "bn",
    },
    qrUrl: qrUrlFor(doc.qrCode),
    posterKey: doc.posterKey,
  };
  return { spec, fingerprint: fingerprint(spec, doc.r2Key, total), total };
}

export type SlipJobView =
  /** cannot be printed (not scanned, or failed its check) */
  | { state: "unavailable" }
  /** never asked for, or the settings changed since: ask again */
  | { state: "none" | "stale" }
  | { state: "queued" | "done" | "failed"; total: number; parts: number; done: number; error: string | null };

async function view(tx: Tx, userId: string, documentId: string, now: Current | null): Promise<SlipJobView> {
  if (!now) return { state: "unavailable" };
  const [job] = await tx
    .select({ id: slipJobs.id, fingerprint: slipJobs.fingerprint, status: slipJobs.status, total: slipJobs.total, error: slipJobs.error })
    .from(slipJobs)
    .where(and(eq(slipJobs.documentId, documentId), eq(slipJobs.ownerId, userId)))
    .limit(1);
  if (!job) return { state: "none" };
  if (job.fingerprint !== now.fingerprint) return { state: "stale" };
  const parts = await tx
    .select({ status: slipParts.status })
    .from(slipParts)
    .where(and(eq(slipParts.jobId, job.id), eq(slipParts.ownerId, userId)));
  return {
    state: job.status,
    total: job.total,
    parts: parts.length,
    done: parts.filter((p) => p.status === "done").length,
    error: job.error,
  };
}

/** Progress of a list's slip PDFs. */
export async function getSlipJob(userId: string, documentId: string): Promise<SlipJobView> {
  return withUser(userId, async (tx) => view(tx, userId, documentId, await current(tx, userId, documentId)));
}

/**
 * Ask for a list's slip PDFs. Reuses the current job when nothing changed (and it did not
 * fail); otherwise replaces it with a new one, deleting the old PDFs.
 */
export async function requestSlips(userId: string, documentId: string, ip?: string | null): Promise<SlipJobView> {
  const { result, oldKeys } = await withUser(userId, async (tx) => {
    const now = await current(tx, userId, documentId, true); // lock: one job per ask at a time
    if (!now) return { result: { state: "unavailable" } as SlipJobView, oldKeys: [] };
    const [old] = await tx
      .select({ id: slipJobs.id, fingerprint: slipJobs.fingerprint, status: slipJobs.status })
      .from(slipJobs)
      .where(and(eq(slipJobs.documentId, documentId), eq(slipJobs.ownerId, userId)))
      .limit(1);
    if (old && old.fingerprint === now.fingerprint && old.status !== "failed") {
      return { result: await view(tx, userId, documentId, now), oldKeys: [] };
    }
    const oldKeys = old ? await dropJob(tx, userId, old.id) : [];
    const [job] = await tx
      .insert(slipJobs)
      .values({ ownerId: userId, documentId, fingerprint: now.fingerprint, spec: now.spec, total: now.total })
      .returning({ id: slipJobs.id });
    await tx.insert(slipParts).values(
      partsFor(now.total, now.spec.perPage).map((p) => ({ jobId: job.id, ownerId: userId, part: p.part, start: p.start, count: p.count })),
    );
    await audit(tx, userId, "slips.request", "voter_documents", documentId, ip);
    return { result: await view(tx, userId, documentId, now), oldKeys };
  });
  if (oldKeys.length) await deleteObjects(oldKeys);
  return result;
}

/** Delete a job's rows (inside the caller's transaction); returns its stored PDFs to delete after. */
async function dropJob(tx: Tx, userId: string, jobId: string): Promise<string[]> {
  const keys = await tx
    .select({ key: slipParts.r2Key })
    .from(slipParts)
    .where(and(eq(slipParts.jobId, jobId), eq(slipParts.ownerId, userId)));
  await tx.delete(slipJobs).where(and(eq(slipJobs.id, jobId), eq(slipJobs.ownerId, userId))); // parts cascade
  return keys.flatMap((k) => (k.key ? [k.key] : []));
}

/**
 * A list's scan is starting again: its boxes are about to change, so its slip job goes, inside
 * the same transaction. A worker still making a part then finds no job and throws its PDF away.
 */
export async function dropSlipJobOf(tx: Tx, userId: string, documentId: string): Promise<string[]> {
  const [job] = await tx
    .select({ id: slipJobs.id })
    .from(slipJobs)
    .where(and(eq(slipJobs.documentId, documentId), eq(slipJobs.ownerId, userId)))
    .limit(1);
  return job ? dropJob(tx, userId, job.id) : [];
}

export type SlipDownload = { part: number; url: string; fileName: string; sizeBytes: number };

/** Short-lived links to every part, once the whole job is done and still current. */
export async function slipDownloads(userId: string, documentId: string): Promise<SlipDownload[] | null> {
  const rows = await withUser(userId, async (tx) => {
    const now = await current(tx, userId, documentId);
    const v = await view(tx, userId, documentId, now);
    if (v.state !== "done") return null;
    const [doc] = await tx
      .select({ fileName: voterDocuments.fileName })
      .from(voterDocuments)
      .where(and(eq(voterDocuments.id, documentId), eq(voterDocuments.ownerId, userId)));
    const parts = await tx
      .select({ part: slipParts.part, key: slipParts.r2Key, size: slipParts.sizeBytes })
      .from(slipParts)
      .innerJoin(slipJobs, eq(slipJobs.id, slipParts.jobId))
      .where(and(eq(slipJobs.documentId, documentId), eq(slipParts.ownerId, userId)))
      .orderBy(asc(slipParts.part));
    return { base: baseName(doc?.fileName), parts };
  });
  if (!rows) return null;
  const n = rows.parts.length;
  return Promise.all(
    rows.parts.map(async (p) => {
      const fileName = n === 1 ? `${rows.base}-slips.pdf` : `${rows.base}-slips-${p.part + 1}-of-${n}.pdf`;
      return { part: p.part, fileName, sizeBytes: p.size ?? 0, url: await presignGet(p.key!, DOWNLOAD_TTL, fileName) };
    }),
  );
}

/** The uploaded file's name without ".pdf", safe for a download name. */
function baseName(fileName: string | null | undefined): string {
  const b = (fileName ?? "").replace(/\.pdf$/i, "").replace(/[\\/:*?"<>|]+/g, " ").trim().slice(0, 80);
  return b || "voter-list";
}
