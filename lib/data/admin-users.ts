import "server-only";
import { cache } from "react";
import { clerkClient } from "@clerk/nextjs/server";
import { count, gte, sql } from "drizzle-orm";
import { accountStatus, appSettings, pdfUsage, subscriptions } from "@/lib/db/schema";
import { withUser } from "@/lib/db/tenant";
import { buildRows, overview, type Account, type AdminUserRow, type Facts, type Overview, type Payment } from "@/lib/billing/admin-users";
import { monthDhaka } from "@/lib/billing/plan";

// What the super admin's overview and users list read. Every query runs as the admin, through
// RLS (0021: the admin may read plans, status and PDF counts) and admin_profiles() (0022: name
// and phone only). Nothing here touches a voter table. Emails come from Clerk, never stored.
// The caller has already checked requireAdmin*(): the database checks again.

/** Clerk returns at most 500 a request; past this many users the list needs a search index. */
const PAGE = 500;
const MAX_ACCOUNTS = 20_000;

/** Every Clerk account (id, primary email, joined), newest first. */
export async function clerkAccounts(): Promise<Account[]> {
  const clerk = await clerkClient();
  const out: Account[] = [];
  for (let offset = 0; offset < MAX_ACCOUNTS; offset += PAGE) {
    const { data } = await clerk.users.getUserList({ limit: PAGE, offset, orderBy: "-created_at" });
    for (const u of data) out.push({ id: u.id, email: u.primaryEmailAddress?.emailAddress ?? null, joinedAt: new Date(u.createdAt) });
    if (data.length < PAGE) break;
  }
  return out;
}

/** The plan facts of every user, read as the admin. */
export async function adminFacts(adminId: string, now: Date): Promise<Facts> {
  return withUser(adminId, async (tx) => {
    const profiles = (await tx.execute(sql`select owner_id, full_name, phone from admin_profiles()`)) as unknown as {
      owner_id: string;
      full_name: string | null;
      phone: string | null;
    }[];
    const payments: Payment[] = await tx
      .select({
        id: subscriptions.id,
        ownerId: subscriptions.ownerId,
        plan: subscriptions.plan,
        startsAt: subscriptions.startsAt,
        endsAt: subscriptions.endsAt,
        cancelledAt: subscriptions.cancelledAt,
        amountBdt: subscriptions.amountBdt,
        method: subscriptions.method,
        createdAt: subscriptions.createdAt,
      })
      .from(subscriptions);
    const status = await tx.select({ ownerId: accountStatus.ownerId, suspended: accountStatus.suspended, reason: accountStatus.reason }).from(accountStatus);
    const used = await tx
      .select({ ownerId: pdfUsage.ownerId, n: count() })
      .from(pdfUsage)
      .where(gte(pdfUsage.at, monthDhaka(now).start))
      .groupBy(pdfUsage.ownerId);
    const [settings] = await tx.select({ free: appSettings.freePdfsPerMonth }).from(appSettings);
    return {
      profiles: new Map(profiles.map((p) => [p.owner_id, { name: p.full_name, phone: p.phone }])),
      payments,
      status: new Map(status.map((s) => [s.ownerId, { suspended: s.suspended, reason: s.reason }])),
      used: new Map(used.map((u) => [u.ownerId, u.n])),
      freeLimit: settings?.free ?? 3,
    };
  });
}

/** Everything the admin pages show, read once per request. */
export const adminUsers = cache(async (adminId: string): Promise<{ rows: AdminUserRow[]; overview: Overview; now: Date }> => {
  const now = new Date();
  const [accounts, facts] = await Promise.all([clerkAccounts(), adminFacts(adminId, now)]);
  const rows = buildRows(accounts, facts, now);
  return { rows, overview: overview(rows, facts.payments, now), now };
});
