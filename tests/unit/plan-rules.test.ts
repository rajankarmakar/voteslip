// The plan rules (lib/billing/plan): periods in Bangladesh time, renewals, the free month.
import { describe, expect, test } from "bun:test";
import { addMonthsDhaka, blockedReason, daysLeft, entitlement, monthDhaka, newPeriod, paidRun, type Period, type PlanFacts } from "@/lib/billing/plan";

/** A Dhaka wall-clock time as an instant (Dhaka is UTC+6). */
const dhaka = (s: string) => new Date(`${s}+06:00`);
const period = (start: string, end: string, extra: Partial<Period> = {}): Period => ({
  plan: "6m",
  startsAt: dhaka(start),
  endsAt: dhaka(end),
  cancelledAt: null,
  ...extra,
});
const facts = (p: Partial<PlanFacts> = {}): PlanFacts => ({ suspended: false, suspendReason: null, periods: [], usedThisMonth: 0, freeLimit: 3, ...p });

describe("dates in Bangladesh time", () => {
  test("6 and 12 calendar months keep the day and the time", () => {
    expect(addMonthsDhaka(dhaka("2026-12-28T11:20:00"), 6)).toEqual(dhaka("2027-06-28T11:20:00"));
    expect(addMonthsDhaka(dhaka("2026-12-28T11:20:00"), 12)).toEqual(dhaka("2027-12-28T11:20:00"));
  });

  test("a day the target month lacks falls back to its last day", () => {
    expect(addMonthsDhaka(dhaka("2026-08-31T10:00:00"), 6)).toEqual(dhaka("2027-02-28T10:00:00"));
    expect(addMonthsDhaka(dhaka("2027-08-31T10:00:00"), 6)).toEqual(dhaka("2028-02-29T10:00:00")); // leap year
  });

  test("the date is Dhaka's, not UTC's: 1 a.m. on the 31st in Dhaka is still the 30th in UTC", () => {
    expect(addMonthsDhaka(dhaka("2027-01-31T01:00:00"), 6)).toEqual(dhaka("2027-07-31T01:00:00"));
  });

  test("the free month starts at midnight on the 1st in Dhaka", () => {
    const m = monthDhaka(dhaka("2026-12-31T23:30:00"));
    expect(m.start).toEqual(dhaka("2026-12-01T00:00:00"));
    expect(m.next).toEqual(dhaka("2027-01-01T00:00:00"));
    // 00:30 on 1 Jan in Dhaka is still 31 Dec in UTC, but it is January here
    expect(monthDhaka(dhaka("2027-01-01T00:30:00")).start).toEqual(dhaka("2027-01-01T00:00:00"));
  });

  test("days left count calendar days in Dhaka: 0 on the last day and after", () => {
    const end = dhaka("2026-12-28T11:20:00");
    expect(daysLeft(end, dhaka("2026-12-23T10:00:00"))).toBe(5);
    expect(daysLeft(end, dhaka("2026-12-23T23:59:00"))).toBe(5);
    expect(daysLeft(end, dhaka("2026-12-27T23:59:00"))).toBe(1);
    expect(daysLeft(end, dhaka("2026-12-28T00:10:00"))).toBe(0); // ends today
    expect(daysLeft(end, dhaka("2026-12-29T00:00:00"))).toBe(0);
    // just after midnight in Dhaka is still the previous day in UTC: it counts as the new day
    expect(daysLeft(dhaka("2027-01-02T12:00:00"), dhaka("2027-01-01T00:30:00"))).toBe(1);
  });
});

describe("periods and renewals", () => {
  const now = dhaka("2026-12-23T10:00:00");

  test("a new period starts now when nothing is running", () => {
    expect(newPeriod("12m", [], now)).toEqual({ startsAt: now, endsAt: dhaka("2027-12-23T10:00:00") });
  });

  test("an early renewal starts when the running period ends: no paid day is lost", () => {
    const running = period("2026-06-28T11:20:00", "2026-12-28T11:20:00");
    expect(newPeriod("6m", [running], now)).toEqual({ startsAt: dhaka("2026-12-28T11:20:00"), endsAt: dhaka("2027-06-28T11:20:00") });
  });

  test("a renewal that follows on extends the run; a second renewal stacks after it", () => {
    const a = period("2026-06-28T11:20:00", "2026-12-28T11:20:00");
    const b = period("2026-12-28T11:20:00", "2027-06-28T11:20:00");
    expect(paidRun([b, a], now)?.endsAt).toEqual(dhaka("2027-06-28T11:20:00"));
    expect(paidRun([b, a], now)?.current).toBe(a);
    expect(newPeriod("6m", [a, b], now).startsAt).toEqual(dhaka("2027-06-28T11:20:00"));
  });

  test("cancelled periods don't count, and don't push a renewal back", () => {
    const a = period("2026-06-28T11:20:00", "2026-12-28T11:20:00", { cancelledAt: dhaka("2026-12-01T09:00:00") });
    expect(paidRun([a], now)).toBeNull();
    expect(newPeriod("6m", [a], now).startsAt).toEqual(now);
  });

  test("a period is over at its end instant", () => {
    const a = period("2026-06-28T11:20:00", "2026-12-28T11:20:00");
    expect(paidRun([a], dhaka("2026-12-28T11:19:59"))).not.toBeNull();
    expect(paidRun([a], dhaka("2026-12-28T11:20:00"))).toBeNull();
  });
});

describe("what the user may do", () => {
  const now = dhaka("2026-12-23T10:00:00");

  test("a new user is on the free plan: 3 a month, reset on the 1st", () => {
    const e = entitlement(facts({ usedThisMonth: 1 }), now);
    expect(e).toEqual({ kind: "free", used: 1, limit: 3, left: 2, resetsAt: dhaka("2027-01-01T00:00:00"), lastPaidEnd: null, lastCancelled: false });
    expect(blockedReason(e)).toBeNull();
  });

  test("free plan used up: blocked with the free-limit message", () => {
    expect(blockedReason(entitlement(facts({ usedThisMonth: 3 }), now))).toBe("free_limit");
    expect(blockedReason(entitlement(facts({ usedThisMonth: 7 }), now))).toBe("free_limit"); // never below 0 left
  });

  test("paid: unlimited, whatever the count", () => {
    const e = entitlement(facts({ periods: [period("2026-06-28T11:20:00", "2026-12-28T11:20:00")], usedThisMonth: 40 }), now);
    expect(e).toMatchObject({ kind: "paid", plan: "6m", endsAt: dhaka("2026-12-28T11:20:00"), daysLeft: 5 });
    expect(blockedReason(e)).toBeNull();
  });

  test("expired: back to free; once the free PDFs are used, 'your subscription is over'", () => {
    const periods = [period("2026-06-01T11:00:00", "2026-12-01T11:00:00")];
    const some = entitlement(facts({ periods, usedThisMonth: 1 }), now);
    expect(some).toMatchObject({ kind: "free", left: 2, lastPaidEnd: dhaka("2026-12-01T11:00:00"), lastCancelled: false });
    expect(blockedReason(some)).toBeNull();
    expect(blockedReason(entitlement(facts({ periods, usedThisMonth: 3 }), now))).toBe("expired");
  });

  test("cancelled: back to free with the free-limit message (not 'expired')", () => {
    const periods = [period("2026-12-01T11:00:00", "2027-06-01T11:00:00", { cancelledAt: dhaka("2026-12-10T09:00:00") })];
    const e = entitlement(facts({ periods, usedThisMonth: 3 }), now);
    expect(e).toMatchObject({ kind: "free", lastPaidEnd: dhaka("2026-12-10T09:00:00"), lastCancelled: true });
    expect(blockedReason(e)).toBe("free_limit");
  });

  test("a renewal bought for later doesn't count yet", () => {
    const later = period("2027-01-05T00:00:00", "2027-07-05T00:00:00");
    expect(entitlement(facts({ periods: [later], usedThisMonth: 3 }), now)).toMatchObject({ kind: "free", left: 0, lastPaidEnd: null });
  });

  test("suspended: no PDFs, even on a paid plan; the reason is kept for the message", () => {
    const e = entitlement(facts({ suspended: true, suspendReason: "পেমেন্ট ফেরত গেছে", periods: [period("2026-06-28T11:20:00", "2027-06-28T11:20:00")] }), now);
    expect(e).toEqual({ kind: "suspended", reason: "পেমেন্ট ফেরত গেছে" });
    expect(blockedReason(e)).toBe("suspended");
  });
});
