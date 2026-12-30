import "server-only";
import { and, asc, count, desc, eq, ilike, inArray, ne, notInArray, or, sql, type SQL } from "drizzle-orm";
import { audit } from "@/lib/audit";
import { files, voterDocuments, voters, type Bbox } from "@/lib/db/schema";
import { layoutPart, partsFor } from "@/lib/slips/order";
import { withNoTenant, withUser } from "@/lib/db/tenant";
import { presignGet } from "@/lib/r2";
import { staleOf } from "@/lib/data/slips";
import { clampPage, offsetOf, type Paging } from "@/lib/pagination";
import type { ListFilters, ListState } from "@/lib/validation/documents";
import type { ListDetails } from "@/lib/validation/slip";
import type { SlipDesign } from "@/lib/pdf/slip";
import type { Orientation } from "@/lib/slips/sheet";

const POSTER_URL_TTL = 300;

const own = (userId: string, documentId: string) =>
  and(eq(voterDocuments.id, documentId), eq(voterDocuments.ownerId, userId), ne(voterDocuments.status, "pending"));

export type ListDetailsView = ListDetails & {
  id: string;
  design: SlipDesign;
  orientation: Orientation;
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
        textStyle: voterDocuments.textStyle,
        design: voterDocuments.design,
        orientation: voterDocuments.orientation,
        posterKey: files.r2Key,
        qrCode: voterDocuments.qrCode,
      })
      .from(voterDocuments)
      .leftJoin(files, and(eq(files.id, voterDocuments.posterFileId), eq(files.ownerId, userId), eq(files.status, "ready")))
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

export type FirstSheet = {
  /** 5-minute link to the list's own PDF (the user's file), to cut the boxes from in the browser */
  pdfUrl: string;
  /** voters in the list */
  total: number;
  /** each slot of the first printed sheet: its voter's serial and box, or null (empty slot) */
  slots: ({ serialNo: number; pageNo: number; bbox: Bbox } | null)[];
};

/**
 * The first printed sheet of a checked list at `perPage` (the banner design's preview): which
 * voter's box goes in each slot, in cut-and-stack order. Only positions leave the server; the
 * boxes are cut from the user's own PDF in their browser. null: not the user's, or not checked.
 */
export async function firstSheet(userId: string, documentId: string, perPage: 4 | 6 = 6): Promise<FirstSheet | null> {
  const r = await withUser(userId, async (tx) => {
    const [doc] = await tx
      .select({ key: files.r2Key, total: sql<number>`(select count(*)::int from voters v where v.document_id = voter_documents.id)` })
      .from(voterDocuments)
      .innerJoin(files, and(eq(files.id, voterDocuments.fileId), eq(files.ownerId, userId)))
      .where(and(own(userId, documentId), eq(voterDocuments.status, "ocr_done")))
      .limit(1);
    if (!doc || doc.total === 0) return null;
    const indexes = layoutPart(partsFor(doc.total, perPage)[0], perPage)[0];
    const serials = indexes.flatMap((i) => (i === null ? [] : [i + 1]));
    const rows = await tx
      .select({ serialNo: voters.serialNo, pageNo: voters.pageNo, bbox: voters.bbox })
      .from(voters)
      .where(and(eq(voters.documentId, documentId), eq(voters.ownerId, userId), inArray(voters.serialNo, serials)));
    const bySerial = new Map(rows.map((v) => [v.serialNo, v]));
    return { key: doc.key, total: doc.total, slots: indexes.map((i) => (i === null ? null : (bySerial.get(i + 1) ?? null))) };
  });
  if (!r) return null;
  return { pdfUrl: await presignGet(r.key, POSTER_URL_TTL), total: r.total, slots: r.slots };
}

/** A just-made list's scan: ready (boxes copied from an earlier check of the same PDF), or still to scan. */
export async function scanState(userId: string, documentId: string): Promise<{ found: number; expected: number | null } | null> {
  const [r] = await withUser(userId, (tx) =>
    tx
      .select({
        expected: voterDocuments.expectedCount,
        found: sql<number>`(select count(*)::int from voters v where v.document_id = voter_documents.id)`,
      })
      .from(voterDocuments)
      .where(and(own(userId, documentId), eq(voterDocuments.status, "ocr_done")))
      .limit(1),
  );
  return r ?? null;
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
  design: SlipDesign;
  status: (typeof voterDocuments.$inferSelect)["status"];
  /** Why the list's check failed (status 'failed'). */
  problem: string | null;
  voterCount: number;
  createdAt: Date;
};

/** Escape LIKE wildcards so typed text is matched literally. */
export function likeLiteral(s: string) {
  return `%${s.replace(/[\\%_]/g, (c) => "\\" + c)}%`;
}

// What the database knows of each list's PDF, for filtering. "লেখা বদলেছে" (stale) is worked out
// from fingerprints in lib/data/slips (staleOf); listSavedLists moves those lists to 'none'.
// Correlated sub-queries name the outer table in full: a bare ${voterDocuments.id} renders as "id",
// which Postgres would read as the sub-query's own id column.
const jobStatus = sql`(select j.status from slip_jobs j where j.document_id = voter_documents.id limit 1)`;
const stateOf = sql<ListState>`case
  when ${voterDocuments.status} = 'failed' then 'problem'
  when ${voterDocuments.status} <> 'ocr_done' then 'none'
  when ${jobStatus} = 'done' then 'done'
  when ${jobStatus} = 'queued' then 'making'
  when ${jobStatus} = 'failed' then 'problem'
  else 'none' end`;
const voterCount = sql<number>`(select count(*)::int from voters v where v.document_id = voter_documents.id)`;

export type ListPage = { rows: HomeRow[]; total: number; page: number; counts: Record<ListState | "all", number> };

/**
 * One page of the user's (fully uploaded) lists for the generated-PDF page: searched, filtered
 * and sorted as the URL says, plus how many match each PDF state (for the filter chips).
 */
export async function listSavedLists(userId: string, paging: Paging, f: ListFilters): Promise<ListPage> {
  const base: SQL[] = [eq(voterDocuments.ownerId, userId), ne(voterDocuments.status, "pending")];
  if (f.ward) base.push(eq(voterDocuments.wardNo, f.ward));
  if (f.gender) base.push(eq(voterDocuments.gender, f.gender));
  if (f.design) base.push(eq(voterDocuments.design, f.design));
  if (f.since === "today") base.push(sql`${voterDocuments.createdAt} >= (date_trunc('day', now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka')`);
  if (f.since === "7d") base.push(sql`${voterDocuments.createdAt} >= now() - interval '7 days'`);
  if (f.since === "30d") base.push(sql`${voterDocuments.createdAt} >= now() - interval '30 days'`);
  if (f.q) {
    const pat = likeLiteral(f.q);
    base.push(or(ilike(voterDocuments.areaName, pat), ilike(voterDocuments.centerName, pat), ilike(voterDocuments.fileName, pat))!);
  }
  const dir = f.dir === "asc" ? asc : desc;
  const order = {
    date: [dir(voterDocuments.createdAt)],
    name: [dir(sql`lower(coalesce(nullif(${voterDocuments.areaName}, ''), ${voterDocuments.fileName}, ''))`)],
    ward: [sql`${voterDocuments.wardNo} ${f.dir === "asc" ? sql`asc` : sql`desc`} nulls last`],
    voters: [dir(voterCount)],
  }[f.sort];

  return withUser(userId, async (tx) => {
    const byState = await tx
      .select({ state: stateOf, n: count() })
      .from(voterDocuments)
      .where(and(...base))
      .groupBy(stateOf);
    const counts: ListPage["counts"] = { all: 0, done: 0, making: 0, none: 0, problem: 0 };
    for (const r of byState) {
      counts[r.state] += r.n;
      counts.all += r.n;
    }
    // A PDF made before the list's text or design changed is shown as "make again": it counts
    // and filters as 'none', whatever its stored job state.
    const withJob = await tx
      .select({ id: voterDocuments.id, state: stateOf })
      .from(voterDocuments)
      .where(and(...base, eq(voterDocuments.status, "ocr_done"), sql`exists (select 1 from slip_jobs j where j.document_id = voter_documents.id)`));
    const stale = await staleOf(tx, userId, withJob.map((r) => r.id));
    for (const r of withJob) {
      if (!stale.has(r.id) || r.state === "none") continue;
      counts[r.state] -= 1;
      counts.none += 1;
    }
    const staleIds = [...stale];
    const notStale = staleIds.length ? notInArray(voterDocuments.id, staleIds) : undefined;
    const where = !f.st
      ? and(...base)
      : f.st === "none" && staleIds.length
        ? and(...base, or(sql`${stateOf} = 'none'`, inArray(voterDocuments.id, staleIds)))
        : and(...base, sql`${stateOf} = ${f.st}`, notStale);
    const total = f.st ? counts[f.st] : counts.all;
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
        design: voterDocuments.design,
        status: voterDocuments.status,
        problem: voterDocuments.problem,
        voterCount,
        createdAt: voterDocuments.createdAt,
      })
      .from(voterDocuments)
      .where(where)
      .orderBy(...order, desc(voterDocuments.id))
      .limit(p.size)
      .offset(offsetOf(p));
    return { rows, total, page: p.page, counts };
  });
}
