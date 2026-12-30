import "server-only";
import { and, between, eq, sql } from "drizzle-orm";
import { files, slipJobs, slipParts, voterDocuments, voters } from "@/lib/db/schema";
import { withNoTenant, withUser } from "@/lib/db/tenant";
import { composePart, type VoterBox } from "@/lib/pdf/slip";
import { deleteObject, putObject, readObject } from "@/lib/r2";
import { slipPartKey } from "@/lib/data/slips";
import { sheetsFor } from "@/lib/slips/order";

// One step of a slip worker (scripts/worker.ts): take one part from the queue (migration 0014),
// make its PDF from the government boxes and store it. A big list's parts are shared among
// all running workers; a small list is one part, so one worker.
//
// Runs outside Next.js, as app_user: only claim_slip_part() sees across tenants, and it only
// says which part to make and for whom. Everything else runs under withUser(owner).

type Claim = { job_id: string; part: number; owner_id: string };

/** The list's source PDF, kept between parts: a big list's parts all need the same file. */
let cached: { key: string; bytes: Uint8Array } | null = null;
async function source(key: string): Promise<Uint8Array> {
  if (cached?.key !== key) cached = { key, bytes: await readObject(key) };
  return cached.bytes;
}

export type StepResult = "idle" | "done" | "dropped" | "retry" | "failed";

/** Make one queued part. "idle" when there is nothing to do. */
export async function runOnePart(log: (m: string) => void = () => {}): Promise<StepResult> {
  const rows = (await withNoTenant((tx) => tx.execute(sql`select job_id, part, owner_id from claim_slip_part()`))) as unknown as Claim[];
  if (rows.length === 0) return "idle";
  const { job_id: jobId, part, owner_id: owner } = rows[0];
  const t0 = performance.now();
  try {
    const work = await withUser(owner, async (tx) => {
      // One statement: the job, its part and its list, only while the list is still printable.
      const [w] = await tx
        .select({
          documentId: slipJobs.documentId,
          spec: slipJobs.spec,
          start: slipParts.start,
          count: slipParts.count,
          sourceKey: files.r2Key,
        })
        .from(slipParts)
        .innerJoin(slipJobs, eq(slipJobs.id, slipParts.jobId))
        .innerJoin(voterDocuments, eq(voterDocuments.id, slipJobs.documentId))
        .innerJoin(files, eq(files.id, voterDocuments.fileId))
        .where(
          and(
            eq(slipParts.jobId, jobId),
            eq(slipParts.part, part),
            eq(slipParts.status, "running"),
            eq(voterDocuments.status, "ocr_done"),
          ),
        )
        .limit(1);
      if (!w) return null;
      const boxes = await tx
        .select({ serialNo: voters.serialNo, pageNo: voters.pageNo, bbox: voters.bbox })
        .from(voters)
        .where(and(eq(voters.documentId, w.documentId), eq(voters.ownerId, owner), between(voters.serialNo, w.start + 1, w.start + w.count)))
        .orderBy(voters.serialNo);
      return { ...w, boxes };
    });
    if (!work) return "dropped"; // the job was replaced or the list re-scanned meanwhile

    // composePart indexes the WHOLE list; only this part's range is loaded.
    const list: VoterBox[] = [];
    for (const b of work.boxes) list[b.serialNo - 1] = { pageNo: b.pageNo, bbox: b.bbox };
    for (let i = work.start; i < work.start + work.count; i++) {
      if (!list[i]) throw new Error(`serial ${i + 1} has no box`);
    }

    // Jobs asked for before the poster left the slip still carry a posterKey: ignored. Only the
    // banner design (migration 0018) prints a picture, named by its own pictureKey.
    const { perPage, text, qrUrl, design, pictureKey, orientation, style } = work.spec;
    const picture = design === "banner" && pictureKey ? await readObject(pictureKey) : null;
    const pdf = await composePart(
      await source(work.sourceKey),
      list,
      { perPage, text, qrUrl, design: design ?? "classic", orientation, style },
      { part, start: work.start, count: work.count, sheets: sheetsFor(work.count, perPage) },
      picture,
    );
    const key = slipPartKey(owner, work.documentId, jobId, part);
    await putObject(key, pdf, "application/pdf");

    const kept = await withUser(owner, async (tx) => {
      // Lock the job so two workers finishing its last parts cannot both miss "all done".
      const [job] = await tx
        .select({ id: slipJobs.id })
        .from(slipJobs)
        .where(and(eq(slipJobs.id, jobId), eq(slipJobs.status, "queued")))
        .for("update");
      if (!job) return false;
      const done = await tx
        .update(slipParts)
        .set({ status: "done", r2Key: key, sizeBytes: pdf.length })
        .where(and(eq(slipParts.jobId, jobId), eq(slipParts.part, part), eq(slipParts.status, "running")))
        .returning({ part: slipParts.part });
      if (done.length === 0) return false;
      await tx
        .update(slipJobs)
        .set({ status: "done", finishedAt: sql`now()` })
        .where(
          and(
            eq(slipJobs.id, jobId),
            sql`not exists (select 1 from slip_parts p where p.job_id = ${jobId} and p.status <> 'done')`,
          ),
        );
      return true;
    });
    if (!kept) {
      await deleteObject(key);
      return "dropped";
    }
    log(`job ${jobId} part ${part + 1}: ${work.count} slips, ${pdf.length} bytes, ${Math.round(performance.now() - t0)} ms`);
    return "done";
  } catch (e) {
    // Never voter data in the message: composePart and the checks above only name indexes.
    const message = (e as Error).message.slice(0, 300);
    log(`job ${jobId} part ${part + 1} failed: ${message}`);
    return withUser(owner, async (tx) => {
      const [p] = await tx
        .update(slipParts)
        .set({ status: sql`case when ${slipParts.attempts} >= 3 then 'failed' else 'queued' end` })
        .where(and(eq(slipParts.jobId, jobId), eq(slipParts.part, part), eq(slipParts.status, "running")))
        .returning({ status: slipParts.status });
      if (p?.status !== "failed") return "retry" as const;
      await tx
        .update(slipJobs)
        .set({ status: "failed", error: `part ${part + 1}: ${message}`, finishedAt: sql`now()` })
        .where(and(eq(slipJobs.id, jobId), eq(slipJobs.status, "queued")));
      return "failed" as const;
    });
  }
}
