import "server-only";
import { clerkClient } from "@clerk/nextjs/server";
import { and, count, desc, eq, gt, gte, isNull, sql } from "drizzle-orm";
import { audit } from "@/lib/audit";
import { entitlement, monthDhaka, newPeriod, paidRun, type Entitlement, type Period } from "@/lib/billing/plan";
import { accountEvents, accountStatus, appSettings, pdfUsage, subscriptions, type AccountEventKind, type PaymentMethod, type Plan } from "@/lib/db/schema";
import { withUser, type Tx } from "@/lib/db/tenant";
import type { ActivateInput } from "@/lib/validation/admin";

// One user, as the super admin sees and changes them: plan, payments, PDF counts, timeline,
// suspension. Every query runs as the admin (RLS 0021: the admin reads and writes plans,
// status and timeline, signing each change as itself); no voter table is read. Each change
// writes its timeline event and an audit row in the same transaction. Callers check
// requireAdmin() first; the database checks again.

export type Account = { id: string; email: string | null; joinedAt: Date };

/** The Clerk account, or null when there is none (a typo, or deleted). */
export async function clerkAccount(userId: string): Promise<Account | null> {
  try {
    const u = await (await clerkClient()).users.getUser(userId);
    return { id: u.id, email: u.primaryEmailAddress?.emailAddress ?? null, joinedAt: new Date(u.createdAt) };
  } catch (e) {
    if ((e as { status?: number }).status === 404) return null;
    throw e;
  }
}

export type PaymentRow = {
  id: string;
  plan: Plan;
  startsAt: Date;
  endsAt: Date;
  amountBdt: number;
  method: PaymentMethod;
  reference: string | null;
  note: string | null;
  createdAt: Date;
  cancelledAt: Date | null;
};
export type EventRow = { id: number; kind: AccountEventKind; at: Date; detail: Record<string, string | number | null>; byAdmin: boolean };

export type AdminUserDetail = {
  /** the moment this was read (the page's "now") */
  now: Date;
  name: string | null;
  phone: string | null;
  entitlement: Entitlement;
  /** the paid run covering now (even while suspended) */
  run: { plan: Plan; startsAt: Date; endsAt: Date } | null;
  suspendReason: string | null;
  suspended: boolean;
  payments: PaymentRow[];
  pdfs: { thisMonth: number; total: number };
  events: EventRow[];
  prices: { "6m": number | null; "12m": number | null };
  /** what a new 6- or 12-month period bought now would cover */
  next: Record<Plan, { startsAt: Date; endsAt: Date }>;
};

const periodsOf = (rows: PaymentRow[]): Period[] => rows.map((p) => ({ id: p.id, plan: p.plan, startsAt: p.startsAt, endsAt: p.endsAt, cancelledAt: p.cancelledAt }));

async function paymentsIn(tx: Tx, userId: string): Promise<PaymentRow[]> {
  return tx
    .select({
      id: subscriptions.id,
      plan: subscriptions.plan,
      startsAt: subscriptions.startsAt,
      endsAt: subscriptions.endsAt,
      amountBdt: subscriptions.amountBdt,
      method: subscriptions.method,
      reference: subscriptions.reference,
      note: subscriptions.note,
      createdAt: subscriptions.createdAt,
      cancelledAt: subscriptions.cancelledAt,
    })
    .from(subscriptions)
    .where(eq(subscriptions.ownerId, userId))
    .orderBy(desc(subscriptions.startsAt));
}

export async function adminUserDetail(adminId: string, userId: string, now = new Date()): Promise<AdminUserDetail> {
  return withUser(adminId, async (tx) => {
    const [profile] = (await tx.execute(sql`select full_name, phone from admin_profiles() where owner_id = ${userId}`)) as unknown as {
      full_name: string | null;
      phone: string | null;
    }[];
    const payments = await paymentsIn(tx, userId);
    const [st] = await tx.select({ suspended: accountStatus.suspended, reason: accountStatus.reason }).from(accountStatus).where(eq(accountStatus.ownerId, userId));
    const [month] = await tx.select({ n: count() }).from(pdfUsage).where(and(eq(pdfUsage.ownerId, userId), gte(pdfUsage.at, monthDhaka(now).start)));
    const [total] = await tx.select({ n: count() }).from(pdfUsage).where(eq(pdfUsage.ownerId, userId));
    const events = await tx
      .select({ id: accountEvents.id, kind: accountEvents.kind, at: accountEvents.at, detail: accountEvents.detail, createdBy: accountEvents.createdBy })
      .from(accountEvents)
      .where(eq(accountEvents.ownerId, userId))
      .orderBy(desc(accountEvents.at), desc(accountEvents.id))
      .limit(100);
    const [settings] = await tx
      .select({ free: appSettings.freePdfsPerMonth, p6: appSettings.price6mBdt, p12: appSettings.price12mBdt })
      .from(appSettings);
    const periods = periodsOf(payments);
    const run = paidRun(periods, now);
    return {
      now,
      name: profile?.full_name ?? null,
      phone: profile?.phone ?? null,
      entitlement: entitlement(
        { suspended: st?.suspended ?? false, suspendReason: st?.reason ?? null, periods, usedThisMonth: month?.n ?? 0, freeLimit: settings?.free ?? 3 },
        now,
      ),
      run: run ? { plan: run.current.plan, startsAt: run.current.startsAt, endsAt: run.endsAt } : null,
      suspended: st?.suspended ?? false,
      suspendReason: st?.reason ?? null,
      payments,
      pdfs: { thisMonth: month?.n ?? 0, total: total?.n ?? 0 },
      events: events.map(({ createdBy, ...e }) => ({ ...e, byAdmin: createdBy !== null })),
      prices: { "6m": settings?.p6 ?? null, "12m": settings?.p12 ?? null },
      next: { "6m": newPeriod("6m", periods, now), "12m": newPeriod("12m", periods, now) },
    };
  });
}

/** One change to a user at a time: two tabs can't both renew from the same end date. */
const lockUser = (tx: Tx, userId: string) => tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`admin:${userId}`}))`);

/**
 * Record an offline payment: a new period that starts now, or when the user's paid run ends
 * (a renewal never overlaps). The timeline says "activated", or "renewed" while a plan runs.
 */
export async function activatePlan(adminId: string, input: ActivateInput, ip?: string | null, now = new Date()): Promise<{ id: string; startsAt: Date; endsAt: Date }> {
  return withUser(adminId, async (tx) => {
    await lockUser(tx, input.userId);
    const periods = periodsOf(await paymentsIn(tx, input.userId));
    const renewing = paidRun(periods, now) !== null;
    const { startsAt, endsAt } = newPeriod(input.plan, periods, now);
    const [row] = await tx
      .insert(subscriptions)
      .values({
        ownerId: input.userId,
        plan: input.plan,
        startsAt,
        endsAt,
        amountBdt: input.amountBdt,
        method: input.method,
        reference: input.reference,
        note: input.note,
        createdBy: adminId,
      })
      .returning({ id: subscriptions.id });
    await tx.insert(accountEvents).values({
      ownerId: input.userId,
      kind: renewing ? "renewed" : "activated",
      subscriptionId: row.id,
      detail: { plan: input.plan, method: input.method, amountBdt: input.amountBdt, startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString() },
      createdBy: adminId,
    });
    await audit(tx, adminId, renewing ? "admin.renew" : "admin.activate", "subscriptions", row.id, ip);
    return { id: row.id, startsAt, endsAt };
  });
}

/**
 * Cancel the paid run now: the current period and any renewal queued after it. The user is
 * on the free plan from this moment. Returns how many periods were cancelled (0: nothing ran).
 */
export async function cancelPlan(adminId: string, userId: string, ip?: string | null, now = new Date()): Promise<number> {
  return withUser(adminId, async (tx) => {
    await lockUser(tx, userId);
    const rows = await tx
      .update(subscriptions)
      .set({ cancelledAt: now, cancelledBy: adminId })
      .where(and(eq(subscriptions.ownerId, userId), isNull(subscriptions.cancelledAt), gt(subscriptions.endsAt, now)))
      .returning({ id: subscriptions.id, plan: subscriptions.plan, startsAt: subscriptions.startsAt });
    if (rows.length === 0) return 0;
    const current = rows.find((r) => r.startsAt <= now) ?? rows[0];
    await tx.insert(accountEvents).values({
      ownerId: userId,
      kind: "cancelled",
      subscriptionId: current.id,
      detail: { plan: current.plan, periods: rows.length },
      createdBy: adminId,
    });
    await audit(tx, adminId, "admin.cancel", "subscriptions", current.id, ip);
    return rows.length;
  });
}

/** Suspend (with the reason the user will see) or lift it. False when nothing changed. */
export async function setSuspended(adminId: string, userId: string, suspend: boolean, reason: string | null, ip?: string | null): Promise<boolean> {
  return withUser(adminId, async (tx) => {
    await lockUser(tx, userId);
    const [st] = await tx.select({ suspended: accountStatus.suspended }).from(accountStatus).where(eq(accountStatus.ownerId, userId));
    if ((st?.suspended ?? false) === suspend) return false;
    const values = { suspended: suspend, reason: suspend ? reason : null, updatedAt: new Date(), updatedBy: adminId };
    await tx
      .insert(accountStatus)
      .values({ ownerId: userId, ...values })
      .onConflictDoUpdate({ target: accountStatus.ownerId, set: values });
    await tx.insert(accountEvents).values({
      ownerId: userId,
      kind: suspend ? "suspended" : "unsuspended",
      detail: suspend ? { reason } : {},
      createdBy: adminId,
    });
    await audit(tx, adminId, suspend ? "admin.suspend" : "admin.unsuspend", "account_status", userId, ip);
    return true;
  });
}
