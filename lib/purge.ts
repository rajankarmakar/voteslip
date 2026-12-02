import "server-only";
import { sql } from "drizzle-orm";
import { withNoTenant } from "@/lib/db/tenant";
import { deleteObjects, deletePrefix } from "@/lib/r2";

// "slips" rows are a due list's slip PDF folder (0014); "file" rows are gallery files no list
// uses any more, or abandoned uploads (0016). A list's own row ("document") has no storage:
// its PDF and poster are gallery files.
type Due = { kind: "document" | "slips" | "file"; id: string; r2_key: string | null };

const BATCH = 200;
const MAX_ROUNDS = 25; // ≤ 10,000 rows per run; the next daily run continues

/**
 * Daily retention + cleanup (spec §7, §8): expired voter lists, gallery files that nothing
 * has used for the retention period, and abandoned uploads. Slip folders go first, then the
 * rows (re-checked as still due inside purge_delete), then the deleted files' objects: a file
 * reused in the meantime is not due any more and keeps its object.
 */
export async function purgeExpired(): Promise<{ documents: number; files: number }> {
  let documents = 0;
  let files = 0;
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const due = (await withNoTenant((tx) => tx.execute(sql`select kind, id, r2_key from purge_due(${BATCH})`))) as unknown as Due[];
    if (due.length === 0) break;
    for (const d of due) if (d.kind === "slips" && d.r2_key) await deletePrefix(d.r2_key);
    const docIds = due.filter((d) => d.kind === "document").map((d) => d.id);
    const fileIds = due.filter((d) => d.kind === "file").map((d) => d.id);
    const gone = (await withNoTenant((tx) =>
      tx.execute(sql`select r2_key from purge_delete(${sql.param(docIds)}::uuid[], ${sql.param(fileIds)}::uuid[])`),
    )) as unknown as { r2_key: string }[];
    await deleteObjects(gone.map((g) => g.r2_key));
    documents += docIds.length;
    files += gone.length;
    // A deleted list may have left its files unused: look again before stopping.
    if (due.length < BATCH && docIds.length === 0) break;
  }
  return { documents, files };
}
