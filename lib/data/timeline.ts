import "server-only";
import { and, count, desc, eq, gte } from "drizzle-orm";
import { monthDhaka, paidRun, type Entitlement, type Plan } from "@/lib/billing/plan";
import type { TimelineEvent } from "@/lib/billing/timeline";
import { accountEvents, appSettings, pdfUsage, subscriptions } from "@/lib/db/schema";
import { withUser } from "@/lib/db/tenant";
import { entitlementIn } from "./plan";

export type MyPlan = {
  now: Date;
  entitlement: Entitlement;
  /** the paid run covering now (even while suspended) */
  run: { plan: Plan; startsAt: Date; endsAt: Date } | null;
  pdfsThisMonth: number;
  freeLimit: number;
  events: TimelineEvent[];
};

/**
 * The user's own plan and timeline (Settings › সাবস্ক্রিপশন). RLS shows only their own rows;
 * who did an admin action is not passed on.
 */
export async function getMyPlan(userId: string, now = new Date()): Promise<MyPlan> {
  return withUser(userId, async (tx) => {
    const e = await entitlementIn(tx, userId, now);
    const periods = await tx
      .select({ id: subscriptions.id, plan: subscriptions.plan, startsAt: subscriptions.startsAt, endsAt: subscriptions.endsAt, cancelledAt: subscriptions.cancelledAt })
      .from(subscriptions)
      .where(eq(subscriptions.ownerId, userId));
    const [used] = await tx.select({ n: count() }).from(pdfUsage).where(and(eq(pdfUsage.ownerId, userId), gte(pdfUsage.at, monthDhaka(now).start)));
    const [settings] = await tx.select({ free: appSettings.freePdfsPerMonth }).from(appSettings);
    const events = await tx
      .select({ id: accountEvents.id, kind: accountEvents.kind, at: accountEvents.at, detail: accountEvents.detail })
      .from(accountEvents)
      .where(eq(accountEvents.ownerId, userId))
      .orderBy(desc(accountEvents.at), desc(accountEvents.id))
      .limit(100);
    const run = paidRun(periods, now);
    return {
      now,
      entitlement: e,
      run: run ? { plan: run.current.plan, startsAt: run.current.startsAt, endsAt: run.endsAt } : null,
      pdfsThisMonth: used?.n ?? 0,
      freeLimit: settings?.free ?? 3,
      events,
    };
  });
}
