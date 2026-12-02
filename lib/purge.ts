import "server-only";
import { sql } from "drizzle-orm";
import { withNoTenant } from "@/lib/db/tenant";
import { deleteObjects, deletePrefix } from "@/lib/r2";

// "poster" rows are a due list's poster object (migration 0013) and "slips" rows its slip PDF
// folder (0014): storage only, the list row goes with its "document" row.
type Due = { kind: "document" | "poster" | "slips" | "image"; id: string; r2_key: string };

const BATCH = 200;
const MAX_ROUNDS = 25; // ≤ 10,000 rows per run; the next daily run continues

/**
 * Daily retention + cleanup (spec §7, §8): expired voter lists, abandoned `pending`
 * uploads and stale image uploads. Storage objects go first, then the rows
 * (re-checked as still due inside purge_delete).
 */
export async function purgeExpired(): Promise<{ documents: number; images: number }> {
  let documents = 0;
  let images = 0;
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const due = (await withNoTenant((tx) => tx.execute(sql`select kind, id, r2_key from purge_due(${BATCH})`))) as unknown as Due[];
    if (due.length === 0) break;
    await deleteObjects(due.filter((d) => d.kind !== "slips").map((d) => d.r2_key));
    for (const d of due) if (d.kind === "slips") await deletePrefix(d.r2_key);
    const docIds = due.filter((d) => d.kind === "document").map((d) => d.id);
    const imageIds = due.filter((d) => d.kind === "image").map((d) => d.id);
    await withNoTenant((tx) =>
      tx.execute(sql`select purge_delete(${sql.param(docIds)}::uuid[], ${sql.param(imageIds)}::uuid[])`),
    );
    documents += docIds.length;
    images += imageIds.length;
    if (due.length < BATCH) break;
  }
  return { documents, images };
}
