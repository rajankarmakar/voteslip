import "server-only";
import { sql } from "drizzle-orm";
import { withNoTenant } from "@/lib/db/tenant";

/**
 * The daily plan job (migration 0024): the 7-day and 1-day reminders and the "expired, back
 * to free" entry on each user's timeline, each written once per period. Safe to run again.
 */
export async function runPlanDaily(now = new Date()): Promise<{ reminders: number; expired: number }> {
  const [row] = (await withNoTenant((tx) => tx.execute(sql`select reminders, expired from plan_daily(${now.toISOString()}::timestamptz)`))) as unknown as {
    reminders: number;
    expired: number;
  }[];
  return { reminders: Number(row?.reminders ?? 0), expired: Number(row?.expired ?? 0) };
}
