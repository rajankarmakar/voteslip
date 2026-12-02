import "server-only";
import { sql } from "drizzle-orm";
import { db, type Tx } from "./client";

export type { Tx };

/**
 * The ONLY way the app touches tenant data (spec §6.4).
 * Sets `app.user_id` for this transaction only, so Postgres RLS limits every
 * query to the user's own rows. `userId` must come from requireUser().
 */
export async function withUser<T>(userId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  if (typeof userId !== "string" || userId.length === 0 || userId.length > 128) {
    throw new Error("withUser: invalid user id");
  }
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.user_id', ${userId}, true)`); // true = transaction-local
    return fn(tx);
  });
}

/** Global read-only reference data (geo tables): no tenant scope needed. */
export async function withReadOnly<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(fn, { accessMode: "read only" });
}

/**
 * No tenant set: RLS shows no tenant rows at all. Used ONLY to call SECURITY DEFINER
 * functions: the purge job (migration 0007, touches only rows already due for deletion),
 * the Postgres rate limiter (migration 0010, one counter per call) and the public QR page's
 * poster lookup (migration 0013, one poster key for one exact code).
 */
export async function withNoTenant<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(fn);
}
