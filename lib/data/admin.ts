import "server-only";
import { cache } from "react";
import { sql } from "drizzle-orm";
import { withUser } from "@/lib/db/tenant";

// Whether a user is THE super admin (migration 0021). The app never reads the super_admin
// table: it asks is_super_admin() inside the user's own transaction, the same identity RLS
// trusts, so the database and the app can't disagree. Guards: lib/admin.ts.

/** Whether `userId` is the one super admin. Read once per request. */
export const isSuperAdmin = cache(async (userId: string): Promise<boolean> => {
  const rows = (await withUser(userId, (tx) => tx.execute(sql`select is_super_admin() as ok`))) as unknown as { ok: boolean }[];
  return rows[0]?.ok === true;
});
