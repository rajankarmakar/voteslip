// What a user may do now: the plan rules (migration 0021). Pure: no database, no I/O, no clock
// (every function takes `now`), so the server and the tests agree exactly.
//
// - Suspended: may sign in and see their lists, may not make PDFs.
// - Paid: a 6- or 12-month period covers now (not cancelled). Unlimited PDFs.
// - Otherwise FREE: `limit` PDFs a calendar month in Bangladesh time, counted from the 1st.
//   New users, expired periods and cancelled ones all land here.
// Periods are calendar months in Bangladesh time: 28 Dec 2026 + 6 months = 28 Jun 2027; a day
// the target month lacks falls back to its last day (31 Aug + 6 = 28 Feb, 29 in a leap year).
// A renewal bought before the current period ends starts when it ends, so no paid day is lost.

export type Plan = "6m" | "12m";

/** Bangladesh Standard Time is UTC+6 all year (no daylight saving). */
const DHAKA_MS = 6 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export const PLAN_MONTHS: Record<Plan, number> = { "6m": 6, "12m": 12 };

/** `months` calendar months after `at`, as the wall clock in Dhaka reads them. */
export function addMonthsDhaka(at: Date, months: number): Date {
  const d = new Date(at.getTime() + DHAKA_MS); // its UTC fields now read as Dhaka wall time
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + months;
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const day = Math.min(d.getUTCDate(), lastDay);
  const wall = Date.UTC(y, m, day, d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds());
  return new Date(wall - DHAKA_MS);
}

/** 00:00 on the 1st of `now`'s month in Dhaka, and of the next month (when the free count resets). */
export function monthDhaka(now: Date): { start: Date; next: Date } {
  const d = new Date(now.getTime() + DHAKA_MS);
  const start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) - DHAKA_MS;
  const next = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) - DHAKA_MS;
  return { start: new Date(start), next: new Date(next) };
}

/** Days from `now` to `end` by the calendar in Dhaka (23 Dec → 28 Dec = 5); 0 on the last day and after. */
export function daysLeft(end: Date, now: Date): number {
  if (end.getTime() <= now.getTime()) return 0;
  const day = (d: Date) => Math.floor((d.getTime() + DHAKA_MS) / DAY_MS);
  return day(end) - day(now);
}

export type Period = { id?: string; plan: Plan; startsAt: Date; endsAt: Date; cancelledAt: Date | null };

const live = (p: Period) => p.cancelledAt === null;

/**
 * The paid run covering `now`: the period now falls in, extended by any renewals that follow
 * on without a gap. Null when no live period covers now.
 */
export function paidRun(periods: Period[], now: Date): { current: Period; endsAt: Date } | null {
  const t = now.getTime();
  const ok = periods.filter(live).sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  const current = ok.find((p) => p.startsAt.getTime() <= t && t < p.endsAt.getTime());
  if (!current) return null;
  let end = current.endsAt.getTime();
  for (const p of ok) {
    if (p.startsAt.getTime() <= end && p.endsAt.getTime() > end) end = p.endsAt.getTime();
  }
  return { current, endsAt: new Date(end) };
}

/**
 * The dates of a new period of `plan` bought at `now`: it starts now, or when the user's paid
 * run ends if one is going (a renewal never overlaps or wastes paid days).
 */
export function newPeriod(plan: Plan, periods: Period[], now: Date): { startsAt: Date; endsAt: Date } {
  const run = paidRun(periods, now);
  const startsAt = run ? run.endsAt : now;
  return { startsAt, endsAt: addMonthsDhaka(startsAt, PLAN_MONTHS[plan]) };
}

export type Entitlement =
  | { kind: "suspended"; reason: string | null }
  | { kind: "paid"; plan: Plan; startsAt: Date; endsAt: Date; daysLeft: number }
  | {
      kind: "free";
      used: number;
      limit: number;
      left: number;
      /** when the free count starts again */
      resetsAt: Date;
      /** the end of the user's last paid period, if they ever had one (it has expired) */
      lastPaidEnd: Date | null;
      /** true when the last paid period was cancelled rather than run out */
      lastCancelled: boolean;
    };

export type PlanFacts = {
  suspended: boolean;
  suspendReason: string | null;
  periods: Period[];
  /** PDFs counted since monthDhaka(now).start */
  usedThisMonth: number;
  freeLimit: number;
};

export function entitlement(f: PlanFacts, now: Date): Entitlement {
  if (f.suspended) return { kind: "suspended", reason: f.suspendReason };
  const run = paidRun(f.periods, now);
  if (run) {
    return { kind: "paid", plan: run.current.plan, startsAt: run.current.startsAt, endsAt: run.endsAt, daysLeft: daysLeft(run.endsAt, now) };
  }
  const past = f.periods.filter((p) => p.startsAt.getTime() <= now.getTime()).sort((a, b) => b.startsAt.getTime() - a.startsAt.getTime())[0];
  const lastEnd = past ? (past.cancelledAt && past.cancelledAt < past.endsAt ? past.cancelledAt : past.endsAt) : null;
  const used = Math.max(0, f.usedThisMonth);
  return {
    kind: "free",
    used,
    limit: f.freeLimit,
    left: Math.max(0, f.freeLimit - used),
    resetsAt: monthDhaka(now).next,
    lastPaidEnd: lastEnd,
    lastCancelled: Boolean(past?.cancelledAt),
  };
}

/** Why a PDF cannot be made now, or null when it can. */
export type Blocked = "suspended" | "free_limit" | "expired";

export function blockedReason(e: Entitlement): Blocked | null {
  if (e.kind === "suspended") return "suspended";
  if (e.kind === "paid" || e.left > 0) return null;
  // out of free PDFs: someone whose paid period ran out sees "your subscription is over"
  return e.lastPaidEnd && !e.lastCancelled ? "expired" : "free_limit";
}
