// getEntitlement (lib/data/plan): the plan rules on real rows, read through the user's own RLS.
// Plans and suspensions are written with the owner role here (the admin screens come later).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import postgres from "postgres";

const ownerUrl = process.env.TEST_DATABASE_URL_MIGRATE;
const A = "user_plan_A";
const B = "user_plan_B";
const dhaka = (s: string) => new Date(`${s}+06:00`);
const NOW = dhaka("2026-12-23T10:00:00");

describe.skipIf(!process.env.TEST_DATABASE_URL || !ownerUrl)("plan from the database", () => {
  let owner: postgres.Sql | undefined;
  let plan: typeof import("@/lib/data/plan");

  const clean = async () => {
    if (!owner) return;
    await owner!`delete from account_events where owner_id in (${A}, ${B})`;
    await owner!`delete from subscriptions where owner_id in (${A}, ${B})`;
    await owner!`delete from account_status where owner_id in (${A}, ${B})`;
    await owner!`delete from pdf_usage where owner_id in (${A}, ${B})`;
  };
  const use = (u: string, at: string) =>
    owner!`insert into pdf_usage (owner_id, document_id, at) values (${u}, ${crypto.randomUUID()}, ${dhaka(at)})`;

  beforeAll(async () => {
    owner = postgres(ownerUrl!, { max: 1, onnotice: () => {} });
    plan = await import("@/lib/data/plan");
    await clean();
  });
  afterAll(async () => {
    await clean();
    await owner?.end();
  });

  test("a new user is on the free plan with 3 this month", async () => {
    expect(await plan.getEntitlement(A, NOW)).toMatchObject({ kind: "free", used: 0, limit: 3, left: 3, lastPaidEnd: null });
  });

  test("only this Dhaka month's PDFs count, and only the user's own", async () => {
    await use(A, "2026-11-30T23:59:00"); // last month
    await use(A, "2026-12-01T00:05:00");
    await use(A, "2026-12-20T15:00:00");
    await use(B, "2026-12-21T15:00:00");
    expect(await plan.getEntitlement(A, NOW)).toMatchObject({ kind: "free", used: 2, left: 1 });
    expect(await plan.getEntitlement(B, NOW)).toMatchObject({ kind: "free", used: 1, left: 2 });
  });

  test("a paid period covers now: paid, whatever the count; B is unaffected", async () => {
    await owner!`insert into subscriptions (owner_id, plan, starts_at, ends_at, amount_bdt, method, created_by)
      values (${A}, '6m', ${dhaka("2026-06-28T11:20:00")}, ${dhaka("2026-12-28T11:20:00")}, 1000, 'bkash', 'test')`;
    expect(await plan.getEntitlement(A, NOW)).toMatchObject({ kind: "paid", plan: "6m", endsAt: dhaka("2026-12-28T11:20:00"), daysLeft: 5 });
    expect((await plan.getEntitlement(B, NOW)).kind).toBe("free");
  });

  test("after it ends: free again, with the old end date", async () => {
    expect(await plan.getEntitlement(A, dhaka("2026-12-29T09:00:00"))).toMatchObject({ kind: "free", lastPaidEnd: dhaka("2026-12-28T11:20:00") });
  });

  test("suspended beats paid, with the reason", async () => {
    await owner!`insert into account_status (owner_id, suspended, reason, updated_by) values (${A}, true, 'test reason', 'test')`;
    expect(await plan.getEntitlement(A, NOW)).toEqual({ kind: "suspended", reason: "test reason" });
    await owner!`update account_status set suspended = false where owner_id = ${A}`;
    expect((await plan.getEntitlement(A, NOW)).kind).toBe("paid");
  });

  test("the free limit comes from the settings row", async () => {
    await owner!`update app_settings set free_pdfs_per_month = 5`;
    try {
      expect(await plan.getEntitlement(B, NOW)).toMatchObject({ kind: "free", limit: 5, left: 4 });
    } finally {
      await owner!`update app_settings set free_pdfs_per_month = 3`;
    }
  });
});
