import "server-only";
import { and, asc, count, desc, eq, inArray, type SQL } from "drizzle-orm";
import { audit } from "@/lib/audit";
import { clampPage, offsetOf, type Paging } from "@/lib/pagination";
import { exportLog, voterDocuments, voters } from "@/lib/db/schema";
import { withUser } from "@/lib/db/tenant";
import { isSlipLayout, type SlipLayout } from "@/lib/slips/layout";
import type { SlipVoter } from "@/lib/slips/templates";
import { storedExportSchema, type ExportFilters, type StoredExport } from "@/lib/validation/export";

const PROCESSED = ["ocr_done", "reviewed"] as const;

/** Slips per print job (spec §8: about 100). Divisible by 4 and 6 so parts end on a full sheet. */
export const PART_SIZE = 120;

type Filters = Pick<ExportFilters, "ward" | "area" | "gender" | "includeReview">;

function where(userId: string, f: Filters): SQL {
  const c: SQL[] = [
    eq(voters.ownerId, userId),
    eq(voterDocuments.ownerId, userId),
    inArray(voterDocuments.status, [...PROCESSED]),
  ];
  if (f.ward != null) c.push(eq(voterDocuments.wardNo, f.ward));
  if (f.area != null) c.push(eq(voterDocuments.areaName, f.area));
  if (f.gender !== "all") c.push(eq(voterDocuments.gender, f.gender));
  if (!f.includeReview) c.push(eq(voters.needsReview, false));
  return and(...c)!;
}

/** Ward + area pairs the user has processed lists for (filter dropdowns). */
export async function exportOptions(userId: string): Promise<{ ward: number | null; area: string | null }[]> {
  return withUser(userId, (tx) =>
    tx
      .selectDistinct({ ward: voterDocuments.wardNo, area: voterDocuments.areaName })
      .from(voterDocuments)
      .where(and(eq(voterDocuments.ownerId, userId), inArray(voterDocuments.status, [...PROCESSED])))
      .orderBy(asc(voterDocuments.wardNo), asc(voterDocuments.areaName)),
  );
}

export async function countExportVoters(userId: string, f: Filters): Promise<number> {
  const [r] = await withUser(userId, (tx) =>
    tx
      .select({ n: count() })
      .from(voters)
      .innerJoin(voterDocuments, eq(voters.documentId, voterDocuments.id))
      .where(where(userId, f)),
  );
  return r.n;
}

/**
 * One export = one export_log row (spec §11). Stores the filters and the design used,
 * so the print view (and "আবার খুলুন") renders exactly this selection. null if nobody matches.
 */
export async function createExport(
  userId: string,
  f: ExportFilters,
  design: { candidateId: string | null; formatId: string | null },
  ip?: string | null,
): Promise<{ id: string; voterCount: number } | null> {
  return withUser(userId, async (tx) => {
    const [{ n }] = await tx
      .select({ n: count() })
      .from(voters)
      .innerJoin(voterDocuments, eq(voters.documentId, voterDocuments.id))
      .where(where(userId, f));
    if (n === 0) return null;
    const filters: StoredExport = {
      ward: f.ward,
      area: f.area,
      gender: f.gender,
      includeReview: f.includeReview,
      candidateId: design.candidateId,
      formatId: design.formatId,
    };
    const [row] = await tx
      .insert(exportLog)
      .values({ ownerId: userId, filters, layout: f.layout, voterCount: n })
      .returning({ id: exportLog.id });
    await audit(tx, userId, "export.create", "export_log", row.id, ip);
    return { id: row.id, voterCount: n };
  });
}

export type ExportRecord = {
  id: string;
  layout: SlipLayout;
  filters: StoredExport;
  voterCount: number;
  createdAt: Date;
};

function toRecord(r: typeof exportLog.$inferSelect): ExportRecord | null {
  const filters = storedExportSchema.safeParse(r.filters);
  if (!filters.success || !isSlipLayout(r.layout)) return null;
  return { id: r.id, layout: r.layout, filters: filters.data, voterCount: r.voterCount, createdAt: r.createdAt };
}

/** undefined for unknown ids and other users' ids alike. */
export async function getExport(userId: string, id: string): Promise<ExportRecord | undefined> {
  const [row] = await withUser(userId, (tx) =>
    tx
      .select()
      .from(exportLog)
      .where(and(eq(exportLog.id, id), eq(exportLog.ownerId, userId)))
      .limit(1),
  );
  return (row && toRecord(row)) || undefined;
}

/** One page of the user's previous exports, newest first, plus the total. */
export async function listExports(
  userId: string,
  paging: Paging = { page: 1, size: 20 },
): Promise<{ rows: ExportRecord[]; total: number; page: number }> {
  return withUser(userId, async (tx) => {
    const [{ total }] = await tx.select({ total: count() }).from(exportLog).where(eq(exportLog.ownerId, userId));
    const p = clampPage(paging, total);
    const rows = await tx
      .select()
      .from(exportLog)
      .where(eq(exportLog.ownerId, userId))
      .orderBy(desc(exportLog.createdAt), desc(exportLog.id))
      .limit(p.size)
      .offset(offsetOf(p));
    return { rows: rows.map(toRecord).filter((r): r is ExportRecord => r !== null), total, page: p.page };
  });
}

/** One print part: voters in a stable order (ward, area, list, serial) with their list's ward/area. */
export async function listExportVoters(userId: string, f: Filters, offset: number, limit: number): Promise<SlipVoter[]> {
  return withUser(userId, (tx) =>
    tx
      .select({
        serialNo: voters.serialNo,
        name: voters.name,
        voterNo: voters.voterNo,
        father: voters.father,
        mother: voters.mother,
        address: voters.address,
        wardNo: voterDocuments.wardNo,
        areaName: voterDocuments.areaName,
      })
      .from(voters)
      .innerJoin(voterDocuments, eq(voters.documentId, voterDocuments.id))
      .where(where(userId, f))
      .orderBy(
        asc(voterDocuments.wardNo),
        asc(voterDocuments.areaName),
        asc(voterDocuments.gender),
        asc(voterDocuments.createdAt),
        asc(voterDocuments.id),
        asc(voters.serialNo),
      )
      .limit(limit)
      .offset(offset),
  );
}
