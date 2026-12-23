// lib/billing/admin-users: the admin's users list and overview numbers, from fixed facts.
import { describe, expect, test } from "bun:test";
import {
  buildRows,
  inStatus,
  overview,
  parseUserFilter,
  searchRows,
  statusCounts,
  type Account,
  type Facts,
  type Payment,
} from "@/lib/billing/admin-users";

const dhaka = (s: string) => new Date(`${s}+06:00`);
const NOW = dhaka("2026-12-23T10:00:00");

const acct = (id: string, joined: string, email: string | null = `${id}@example.com`): Account => ({ id, email, joinedAt: dhaka(joined) });
const pay = (ownerId: string, plan: "6m" | "12m", starts: string, ends: string, extra: Partial<Payment> = {}): Payment => ({
  ownerId,
  plan,
  startsAt: dhaka(starts),
  endsAt: dhaka(ends),
  cancelledAt: null,
  amountBdt: plan === "6m" ? 500 : 900,
  method: "bkash",
  createdAt: dhaka(starts),
  ...extra,
});

// paid (long), paid ending in 5 days, expired → free and out of PDFs, new free, suspended while paid
const accounts = [
  acct("paid", "2026-01-10T09:00:00"),
  acct("soon", "2026-06-01T09:00:00"),
  acct("gone", "2026-03-01T09:00:00"),
  acct("fresh", "2026-12-20T09:00:00", null),
  acct("held", "2026-12-02T09:00:00"),
];
const payments = [
  pay("paid", "12m", "2026-12-05T12:00:00", "2027-12-05T12:00:00", { method: "cash" }),
  pay("soon", "6m", "2026-06-28T12:00:00", "2026-12-28T12:00:00", { createdAt: dhaka("2026-06-28T12:00:00") }),
  pay("gone", "6m", "2026-03-01T12:00:00", "2026-09-01T12:00:00"),
  pay("held", "12m", "2026-12-10T12:00:00", "2027-12-10T12:00:00", { method: "bank" }),
  // recorded this month, then cancelled: not income
  pay("fresh", "6m", "2026-12-21T12:00:00", "2027-06-21T12:00:00", { cancelledAt: dhaka("2026-12-21T13:00:00") }),
];
const facts: Facts = {
  profiles: new Map([
    ["paid", { name: "রহিম উদ্দিন", phone: "01700000101" }],
    ["soon", { name: "Salma Akter", phone: "+8801700000102" }],
  ]),
  payments,
  status: new Map([["held", { suspended: true, reason: "পেমেন্ট ফেরত গেছে" }]]),
  used: new Map([
    ["paid", 18],
    ["gone", 3],
    ["fresh", 1],
  ]),
  freeLimit: 3,
};
const rows = buildRows(accounts, facts, NOW);
const byId = (id: string) => rows.find((r) => r.id === id)!;

describe("buildRows", () => {
  test("newest first, one row per Clerk account, joined with name and phone", () => {
    expect(rows.map((r) => r.id)).toEqual(["fresh", "held", "soon", "gone", "paid"]);
    expect(byId("paid")).toMatchObject({ name: "রহিম উদ্দিন", phone: "01700000101", email: "paid@example.com" });
    expect(byId("fresh")).toMatchObject({ name: null, phone: null, email: null });
  });

  test("status, plan, end and days left", () => {
    expect(byId("paid")).toMatchObject({ status: "active", plan: "12m", daysLeft: 347, used: 18 });
    expect(byId("soon")).toMatchObject({ status: "soon", plan: "6m", daysLeft: 5 });
    expect(byId("gone")).toMatchObject({ status: "free", expired: true, plan: null, daysLeft: null, endsAt: dhaka("2026-09-01T12:00:00") });
    // cancelled is free too, but not "expired": it ended when it was cancelled
    expect(byId("fresh")).toMatchObject({ status: "free", expired: false, plan: null, endsAt: dhaka("2026-12-21T13:00:00") });
    // suspended still shows the period they paid for
    expect(byId("held")).toMatchObject({ status: "suspended", plan: "12m", daysLeft: null });
  });
});

describe("filters", () => {
  const f = (p: Record<string, unknown>) => parseUserFilter(p);

  test("unknown values fall back to all", () => {
    expect(f({ status: "x", plan: ["12m"], q: "  রহিম " })).toEqual({ q: "রহিম", status: "all", plan: "12m" });
    expect(f({})).toEqual({ q: "", status: "all", plan: "all" });
  });

  test("search by name, email or phone (Bangla digits, any spacing)", () => {
    const ids = (q: string) => searchRows(rows, f({ q })).map((r) => r.id);
    expect(ids("rahim")).toEqual([]);
    expect(ids("রহিম")).toEqual(["paid"]);
    expect(ids("SALMA")).toEqual(["soon"]);
    expect(ids("gone@example")).toEqual(["gone"]);
    expect(ids("০১৭০০-০০০১০২")).toEqual(["soon"]);
    expect(ids("0170000010")).toEqual(["soon", "paid"]);
  });

  test("plan filter, and status tabs counted after it ('active' includes ending soon)", () => {
    expect(searchRows(rows, f({ plan: "free" })).map((r) => r.id)).toEqual(["fresh", "gone"]);
    expect(searchRows(rows, f({ plan: "12m" })).map((r) => r.id)).toEqual(["held", "paid"]);
    expect(statusCounts(rows)).toEqual({ all: 5, active: 2, soon: 1, free: 2, suspended: 1 });
    expect(rows.filter((r) => inStatus(r, "active")).map((r) => r.id)).toEqual(["soon", "paid"]);
  });
});

describe("overview", () => {
  const o = overview(rows, payments, NOW);

  test("users, plans, free and suspended", () => {
    expect(o).toMatchObject({ users: 5, newThisMonth: 2, active: 2, byPlan: { "6m": 1, "12m": 1 }, free: 2, expiredToFree: 1, suspended: 1 });
    expect(o.soon.map((r) => r.id)).toEqual(["soon"]);
  });

  test("income this month: recorded this month and not cancelled", () => {
    expect(o).toMatchObject({ revenueBdt: 1800, paymentsThisMonth: 2, byMethod: { cash: 1, bank: 1, bkash: 0 } });
  });

  test("PDFs this month, and how many came from free users", () => {
    expect(o).toMatchObject({ pdfsThisMonth: 22, pdfsFromFree: 4 });
  });
});
