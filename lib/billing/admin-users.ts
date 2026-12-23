// The super admin's users list and overview numbers, from facts already read: Clerk accounts
// (email, joined), each user's plan rows, status and this month's PDF count. Pure (no I/O, no
// clock: every function takes `now`), so the tests pin every number. No voter data anywhere.
import { toAsciiDigits } from "@/lib/text";
import { entitlement, monthDhaka, paidRun, type Entitlement, type Period, type Plan } from "./plan";

/** A plan "ends soon" within this many days (the overview card and the users filter). */
export const SOON_DAYS = 7;

export type Account = { id: string; email: string | null; joinedAt: Date };
export type Payment = Period & { ownerId: string; amountBdt: number; method: "cash" | "bkash" | "bank"; createdAt: Date };
export type Facts = {
  profiles: Map<string, { name: string | null; phone: string | null }>;
  /** every subscription row (with what was paid) */
  payments: Payment[];
  status: Map<string, { suspended: boolean; reason: string | null }>;
  /** PDFs made since the start of this Dhaka month, by user */
  used: Map<string, number>;
  freeLimit: number;
};

export type Status = "active" | "soon" | "free" | "suspended";

export type AdminUserRow = {
  id: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  joinedAt: Date;
  entitlement: Entitlement;
  status: Status;
  /** a paid period ran out (not cancelled) and the user is now on the free plan */
  expired: boolean;
  /** the paid run covering now (shown even for a suspended user), else null */
  plan: Plan | null;
  endsAt: Date | null;
  daysLeft: number | null;
  used: number;
  freeLimit: number;
};

export function statusOf(e: Entitlement): Status {
  if (e.kind === "suspended") return "suspended";
  if (e.kind === "free") return "free";
  return e.daysLeft <= SOON_DAYS ? "soon" : "active";
}

/** One row per Clerk account, newest first. A user with no rows of ours is on the free plan. */
export function buildRows(accounts: Account[], f: Facts, now: Date): AdminUserRow[] {
  const periodsOf = new Map<string, Period[]>();
  for (const p of f.payments) periodsOf.set(p.ownerId, [...(periodsOf.get(p.ownerId) ?? []), p]);
  return accounts
    .map((a) => {
      const periods = periodsOf.get(a.id) ?? [];
      const st = f.status.get(a.id);
      const used = f.used.get(a.id) ?? 0;
      const e = entitlement(
        { suspended: st?.suspended ?? false, suspendReason: st?.reason ?? null, periods, usedThisMonth: used, freeLimit: f.freeLimit },
        now,
      );
      const run = paidRun(periods, now);
      const p = f.profiles.get(a.id);
      return {
        id: a.id,
        name: p?.name ?? null,
        email: a.email,
        phone: p?.phone ?? null,
        joinedAt: a.joinedAt,
        entitlement: e,
        status: statusOf(e),
        expired: e.kind === "free" && e.lastPaidEnd !== null && !e.lastCancelled,
        plan: run?.current.plan ?? null,
        endsAt: run?.endsAt ?? (e.kind === "free" ? e.lastPaidEnd : null),
        daysLeft: e.kind === "paid" ? e.daysLeft : null,
        used,
        freeLimit: f.freeLimit,
      };
    })
    .sort((a, b) => b.joinedAt.getTime() - a.joinedAt.getTime());
}

export const STATUS_FILTERS = ["all", "active", "soon", "free", "suspended"] as const;
export const PLAN_FILTERS = ["all", "6m", "12m", "free"] as const;
export type UserFilter = { q: string; status: (typeof STATUS_FILTERS)[number]; plan: (typeof PLAN_FILTERS)[number] };

const one = (v: unknown) => (Array.isArray(v) ? v[0] : v);

/** The list's filters from the URL; anything unknown falls back to "all" (never an error). */
export function parseUserFilter(params: Record<string, unknown>): UserFilter {
  const q = one(params.q);
  const status = one(params.status);
  const plan = one(params.plan);
  return {
    q: typeof q === "string" ? q.trim().slice(0, 100) : "",
    status: STATUS_FILTERS.find((s) => s === status) ?? "all",
    plan: PLAN_FILTERS.find((p) => p === plan) ?? "all",
  };
}

/** Whether a row is in a status tab. "active" is every paid plan, ending soon or not. */
export function inStatus(r: AdminUserRow, s: UserFilter["status"]): boolean {
  if (s === "all") return true;
  if (s === "active") return r.status === "active" || r.status === "soon";
  return r.status === s;
}

function inPlan(r: AdminUserRow, p: UserFilter["plan"]): boolean {
  if (p === "all") return true;
  if (p === "free") return r.entitlement.kind === "free";
  return r.plan === p;
}

/** Name, email or phone contains the search (any case; Bangla or English digits; phone ignores +, spaces, dashes). */
function matches(r: AdminUserRow, q: string): boolean {
  if (!q) return true;
  const text = toAsciiDigits(q).toLowerCase();
  const digits = text.replace(/[\s+\-()]/g, "");
  return (
    (r.name ?? "").toLowerCase().includes(text) ||
    (r.email ?? "").toLowerCase().includes(text) ||
    (/^[0-9]+$/.test(digits) && (r.phone ?? "").includes(digits))
  );
}

/** Rows that match the search and plan, before the status tab (its counts come from these). */
export function searchRows(rows: AdminUserRow[], f: UserFilter): AdminUserRow[] {
  return rows.filter((r) => matches(r, f.q) && inPlan(r, f.plan));
}

export function statusCounts(rows: AdminUserRow[]): Record<UserFilter["status"], number> {
  const c = { all: rows.length, active: 0, soon: 0, free: 0, suspended: 0 };
  for (const r of rows) for (const s of STATUS_FILTERS) if (s !== "all" && inStatus(r, s)) c[s]++;
  return c;
}

export type Overview = {
  users: number;
  newThisMonth: number;
  active: number;
  byPlan: Record<Plan, number>;
  soon: AdminUserRow[];
  free: number;
  expiredToFree: number;
  suspended: number;
  revenueBdt: number;
  paymentsThisMonth: number;
  byMethod: Record<Payment["method"], number>;
  pdfsThisMonth: number;
  pdfsFromFree: number;
};

/** The overview's numbers. Money counts periods recorded this Dhaka month and not cancelled. */
export function overview(rows: AdminUserRow[], payments: Payment[], now: Date): Overview {
  const { start } = monthDhaka(now);
  const thisMonth = (d: Date) => d.getTime() >= start.getTime() && d.getTime() <= now.getTime();
  const paid = payments.filter((p) => thisMonth(p.createdAt) && p.cancelledAt === null);
  const o: Overview = {
    users: rows.length,
    newThisMonth: rows.filter((r) => thisMonth(r.joinedAt)).length,
    active: 0,
    byPlan: { "6m": 0, "12m": 0 },
    soon: rows.filter((r) => r.status === "soon").sort((a, b) => a.endsAt!.getTime() - b.endsAt!.getTime()),
    free: 0,
    expiredToFree: 0,
    suspended: 0,
    revenueBdt: paid.reduce((s, p) => s + p.amountBdt, 0),
    paymentsThisMonth: paid.length,
    byMethod: { bkash: 0, cash: 0, bank: 0 },
    pdfsThisMonth: rows.reduce((s, r) => s + r.used, 0),
    pdfsFromFree: rows.filter((r) => r.entitlement.kind === "free").reduce((s, r) => s + r.used, 0),
  };
  for (const p of paid) o.byMethod[p.method]++;
  for (const r of rows) {
    const e = r.entitlement;
    if (e.kind === "paid") {
      o.active++;
      o.byPlan[e.plan]++;
    } else if (e.kind === "free") {
      o.free++;
      if (r.expired) o.expiredToFree++;
    } else o.suspended++;
  }
  return o;
}
