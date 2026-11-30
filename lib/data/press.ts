import "server-only";
import { and, asc, count, eq, inArray, sql } from "drizzle-orm";
import { voterDocuments, voters } from "@/lib/db/schema";
import { withUser } from "@/lib/db/tenant";
import { perPage, type SlipLayout } from "@/lib/slips/layout";
import type { Paper } from "@/lib/validation/press";

export type PressRow = { ward: number | null; male: number; female: number; total: number; pages: number };
export type PressSummary = { rows: PressRow[]; totals: Omit<PressRow, "ward"> };

/**
 * Press report (spec §10 প্রেস রিপোর্ট): slips per ward, split by gender, and how many
 * sheets the press must print. Counts follow the export default: processed lists only,
 * voters still needing review excluded. A3 sheets carry two A4 pages.
 */
export async function pressSummary(
  userId: string,
  f: { ward: number | null; layout: SlipLayout; paper: Paper },
): Promise<PressSummary> {
  const where = [
    eq(voters.ownerId, userId),
    eq(voterDocuments.ownerId, userId),
    inArray(voterDocuments.status, ["ocr_done", "reviewed"]),
    eq(voters.needsReview, false),
  ];
  if (f.ward != null) where.push(eq(voterDocuments.wardNo, f.ward));

  const raw = await withUser(userId, (tx) =>
    tx
      .select({
        ward: voterDocuments.wardNo,
        male: sql<number>`count(*) filter (where ${voterDocuments.gender} = 'male')::int`,
        female: sql<number>`count(*) filter (where ${voterDocuments.gender} = 'female')::int`,
        total: count(),
      })
      .from(voters)
      .innerJoin(voterDocuments, eq(voters.documentId, voterDocuments.id))
      .where(and(...where))
      .groupBy(voterDocuments.wardNo)
      .orderBy(asc(voterDocuments.wardNo)),
  );

  const sheets = (n: number) => {
    const a4 = Math.ceil(n / perPage(f.layout));
    return f.paper === "A3" ? Math.ceil(a4 / 2) : a4;
  };
  const rows = raw.map((r) => ({ ...r, pages: sheets(r.total) }));
  const totals = rows.reduce(
    (t, r) => ({ male: t.male + r.male, female: t.female + r.female, total: t.total + r.total, pages: t.pages + r.pages }),
    { male: 0, female: 0, total: 0, pages: 0 },
  );
  return { rows, totals };
}
