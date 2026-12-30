import "server-only";
import { createHash } from "node:crypto";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { audit } from "@/lib/audit";
import { blockedReason, type Blocked } from "@/lib/billing/plan";
import { entitlementIn } from "@/lib/data/plan";
import { files, pdfUsage, slipJobs, slipParts, userSettings, voterDocuments, voters, type JobSpec } from "@/lib/db/schema";
import { withUser, type Tx } from "@/lib/db/tenant";
import { deleteObjects, presignGet } from "@/lib/r2";
import { partsFor } from "@/lib/slips/order";
import { legacyOrientation } from "@/lib/slips/sheet";
import { resolveStyles, styleChanges, styleLayout } from "@/lib/slips/text-style";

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

/**
 * Same list, same settings, same scan → same fingerprint, so the PDFs are reused. A classic
 * spec hashes exactly as before migration 0018, so existing PDFs stay current.
 */
export function fingerprint(spec: JobSpec, sourceKey: string, total: number): string {
  const base: unknown[] = [spec.perPage, spec.text, spec.qrUrl, sourceKey, total];
  // "banner-2": the full-width picture layout; PDFs from the first banner layout are made again
  if (spec.design === "banner") base.push("banner-2", spec.pictureKey ?? null);
  // only a list printed the other way up from before 0020 hashes its orientation
  const o = spec.orientation ?? legacyOrientation(spec.design, spec.perPage);
  if (o !== legacyOrientation(spec.design, spec.perPage)) base.push({ orientation: o });
  // only a list with sizes or weights changed from the defaults (0025) hashes them
  if (spec.style) base.push({ style: spec.style });
  const canon = JSON.stringify(base);
  return createHash("sha256").update(canon).digest("hex");
}

type Current = { spec: JobSpec; fingerprint: string; total: number };

/**
 * What each list would print now; lists that cannot be printed (not yours, not scanned, or
 * failed their check) are left out. `lock` holds the list rows until the transaction ends.
 */
async function currentMany(tx: Tx, userId: string, ids: string[], lock = false): Promise<Map<string, Current>> {
  const out = new Map<string, Current>();
  if (ids.length === 0) return out;
  const picture = alias(files, "picture");
  const q = tx
    .select({
      id: voterDocuments.id,
      status: voterDocuments.status,
      r2Key: files.r2Key,
      perPage: voterDocuments.perPage,
      design: voterDocuments.design,
      orientation: voterDocuments.orientation,
      textStyle: voterDocuments.textStyle,
      pictureKey: picture.r2Key,
      line1: voterDocuments.slipLine1,
      line2: voterDocuments.slipLine2,
      footer: voterDocuments.slipFooter,
      centerName: voterDocuments.centerName,
      areaName: voterDocuments.areaName,
      wardNo: voterDocuments.wardNo,
      qrCode: voterDocuments.qrCode,
    })
    .from(voterDocuments)
    .innerJoin(files, and(eq(files.id, voterDocuments.fileId), eq(files.ownerId, userId)))
    .leftJoin(picture, and(eq(picture.id, voterDocuments.posterFileId), eq(picture.ownerId, userId), eq(picture.status, "ready")))
    .where(and(inArray(voterDocuments.id, ids), eq(voterDocuments.ownerId, userId), eq(voterDocuments.status, "ocr_done")))
    .orderBy(voterDocuments.id);
  const docs = lock ? await q.for("update", { of: voterDocuments }) : await q;
  if (docs.length === 0) return out;
  const [s] = await tx.select({ digits: userSettings.digits }).from(userSettings).where(eq(userSettings.ownerId, userId));
  const counts = await tx
    .select({ id: voters.documentId, total: sql<number>`count(*)::int` })
    .from(voters)
    .where(and(inArray(voters.documentId, docs.map((d) => d.id)), eq(voters.ownerId, userId)))
    .groupBy(voters.documentId);
  const totals = new Map(counts.map((c) => [c.id, c.total]));
  for (const doc of docs) {
    const total = totals.get(doc.id) ?? 0;
    if (total === 0) continue;
    const layout = styleLayout(doc.design, doc.perPage, doc.orientation ?? legacyOrientation(doc.design, doc.perPage));
    const style = styleChanges(resolveStyles(doc.textStyle, layout), layout);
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
      // only the banner design prints the picture, so only it carries (and hashes) it
      ...(doc.design === "banner" ? { design: "banner" as const, pictureKey: doc.pictureKey } : {}),
      orientation: doc.orientation,
      ...(style ? { style } : {}),
    };
    out.set(doc.id, { spec, fingerprint: fingerprint(spec, doc.r2Key, total), total });
  }
  return out;
}

async function current(tx: Tx, userId: string, documentId: string, lock = false): Promise<Current | null> {
  return (await currentMany(tx, userId, [documentId], lock)).get(documentId) ?? null;
}

export type SlipJobView =
  /** cannot be printed (not scanned, or failed its check) */
  | { state: "unavailable" }
  /** never asked for: ask */
  | { state: "none" }
  /** the slip text or design changed since (or, for the banner design, its picture): ask again */
  | { state: "stale" }
  | { state: "queued" | "done" | "failed"; total: number; parts: number; done: number; error: string | null };

async function viewMany(tx: Tx, userId: string, ids: string[], now: Map<string, Current>): Promise<Map<string, SlipJobView>> {
  const out = new Map<string, SlipJobView>(ids.map((id) => [id, { state: "unavailable" }]));
  const printable = ids.filter((id) => now.has(id));
  if (printable.length === 0) return out;
  const jobs = await tx
    .select({
      id: slipJobs.id,
      documentId: slipJobs.documentId,
      fingerprint: slipJobs.fingerprint,
      spec: slipJobs.spec,
      status: slipJobs.status,
      total: slipJobs.total,
      error: slipJobs.error,
      parts: sql<number>`(select count(*)::int from slip_parts p where p.job_id = slip_jobs.id)`,
      done: sql<number>`(select count(*)::int from slip_parts p where p.job_id = slip_jobs.id and p.status = 'done')`,
    })
    .from(slipJobs)
    .where(and(inArray(slipJobs.documentId, printable), eq(slipJobs.ownerId, userId)));
  const byDoc = new Map(jobs.map((j) => [j.documentId, j]));
  for (const id of printable) {
    const job = byDoc.get(id);
    const cur = now.get(id)!;
    if (!job) out.set(id, { state: "none" });
    else if (job.fingerprint !== cur.fingerprint) {
      out.set(id, { state: "stale" });
    } else out.set(id, { state: job.status, total: job.total, parts: job.parts, done: job.done, error: job.error });
  }
  return out;
}

async function view(tx: Tx, userId: string, documentId: string, now: Current | null): Promise<SlipJobView> {
  const m = now ? new Map([[documentId, now]]) : new Map<string, Current>();
  return (await viewMany(tx, userId, [documentId], m)).get(documentId)!;
}

/**
 * Of these lists, the ones whose PDF no longer matches what they would print now ("লেখা
 * বদলেছে"): the database alone cannot tell, so the generated-PDF filters ask here.
 */
export async function staleOf(tx: Tx, userId: string, ids: string[]): Promise<Set<string>> {
  const views = await viewMany(tx, userId, ids, await currentMany(tx, userId, ids));
  return new Set([...views].filter(([, v]) => v.state === "stale").map(([id]) => id));
}

/** Progress of a list's slip PDFs. */
export async function getSlipJob(userId: string, documentId: string): Promise<SlipJobView> {
  return withUser(userId, async (tx) => view(tx, userId, documentId, await current(tx, userId, documentId)));
}

/** Progress of several lists' slip PDFs at once (the home table). Unknown ids: "unavailable". */
export async function getSlipJobs(userId: string, documentIds: string[]): Promise<Record<string, SlipJobView>> {
  const ids = [...new Set(documentIds)];
  return withUser(userId, async (tx) => Object.fromEntries(await viewMany(tx, userId, ids, await currentMany(tx, userId, ids))));
}

/** Why no new PDF may be made now (lib/billing/plan), with what the message needs. */
export type SlipBlocked = {
  state: "blocked";
  reason: Blocked;
  /** the free plan's monthly PDFs */
  limit: number;
  /** when the free count starts again (ISO) */
  resetsAt: string | null;
  /** the admin's reason, for a suspended account */
  note: string | null;
};

/**
 * Ask for a list's slip PDFs. Reuses the current job when nothing changed (and it did not
 * fail): that is a re-download, always allowed. Otherwise the plan is checked and the use is
 * recorded in the same transaction as the new job, so the limit cannot be raced or skipped;
 * retrying a failed job with the same settings does not count again.
 */
export async function requestSlips(userId: string, documentId: string, ip?: string | null): Promise<SlipJobView | SlipBlocked> {
  const { result, oldKeys } = await withUser(userId, async (tx) => {
    // one ask per user at a time: two tabs can't both spend the last free PDF
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`slips:${userId}`}))`);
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
    const retry = old?.fingerprint === now.fingerprint; // same settings, it failed: already counted
    if (!retry) {
      const plan = await entitlementIn(tx, userId);
      const reason = blockedReason(plan);
      if (reason) {
        const blocked: SlipBlocked = {
          state: "blocked",
          reason,
          limit: plan.kind === "free" ? plan.limit : 0,
          resetsAt: plan.kind === "free" ? plan.resetsAt.toISOString() : null,
          note: plan.kind === "suspended" ? plan.reason : null,
        };
        return { result: blocked, oldKeys: [] };
      }
      await tx.insert(pdfUsage).values({ ownerId: userId, documentId });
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
