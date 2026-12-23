import "server-only";
import { and, count, eq, gte } from "drizzle-orm";
import { accountStatus, appSettings, pdfUsage, subscriptions } from "@/lib/db/schema";
import { withUser, type Tx } from "@/lib/db/tenant";
import { entitlement, monthDhaka, type Entitlement, type Period } from "@/lib/billing/plan";

/** The free plan's monthly PDFs when the settings row cannot be read. */
const DEFAULT_FREE_LIMIT = 3;

/**
 * What the user may do now (lib/billing/plan), read inside `tx`, which must be the user's own
 * withUser transaction: RLS shows only their own plan, status and use. The caller that makes a
 * PDF runs this in the SAME transaction that records the use, so the check and the count agree.
 */
export async function entitlementIn(tx: Tx, userId: string, now = new Date()): Promise<Entitlement> {
  const [status] = await tx
    .select({ suspended: accountStatus.suspended, reason: accountStatus.reason })
    .from(accountStatus)
    .where(eq(accountStatus.ownerId, userId));
  const rows = await tx
    .select({
      id: subscriptions.id,
      plan: subscriptions.plan,
      startsAt: subscriptions.startsAt,
      endsAt: subscriptions.endsAt,
      cancelledAt: subscriptions.cancelledAt,
    })
    .from(subscriptions)
    .where(eq(subscriptions.ownerId, userId));
  const [used] = await tx
    .select({ n: count() })
    .from(pdfUsage)
    .where(and(eq(pdfUsage.ownerId, userId), gte(pdfUsage.at, monthDhaka(now).start)));
  const [settings] = await tx.select({ free: appSettings.freePdfsPerMonth }).from(appSettings);
  const periods: Period[] = rows;
  return entitlement(
    {
      suspended: status?.suspended ?? false,
      suspendReason: status?.reason ?? null,
      periods,
      usedThisMonth: used?.n ?? 0,
      freeLimit: settings?.free ?? DEFAULT_FREE_LIMIT,
    },
    now,
  );
}

/** The signed-in user's plan now (the dashboard's plan card, the new-slip form). */
export async function getEntitlement(userId: string, now = new Date()): Promise<Entitlement> {
  return withUser(userId, (tx) => entitlementIn(tx, userId, now));
}
