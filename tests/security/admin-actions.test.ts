// SaaS PR 6: the admin's changes to one user (lib/data/admin-user), on the real database as the
// admin through RLS: activate, renew from the current end, cancel, suspend and lift it. Each
// writes its timeline event and audit row; nobody else can make them. The admin row the test
// database had before is put back afterwards.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import postgres from "postgres";
import { migrate } from "../../scripts/migrate";

const ownerUrl = process.env.TEST_DATABASE_URL_MIGRATE;
const ADMIN = "user_test_act_ADMIN";
const U = "user_test_act_U";
const OTHER = "user_test_act_OTHER";
const USERS = [ADMIN, U, OTHER];
const DAY = 24 * 60 * 60 * 1000;

describe.skipIf(!process.env.TEST_DATABASE_URL || !ownerUrl)("admin actions on a user", () => {
  let owner: postgres.Sql;
  let before: { user_id: string; set_at: Date } | undefined;
  let au: typeof import("@/lib/data/admin-user");
  let plan: typeof import("@/lib/data/plan");

  const fails = async (q: () => Promise<unknown>) => {
    try {
      await q();
      return "";
    } catch (e) {
      const err = e as Error & { cause?: Error };
      return `${err.message} ${err.cause?.message ?? ""}`;
    }
  };
  const events = async () =>
    (await owner<{ kind: string; detail: Record<string, unknown>; created_by: string | null }[]>`
      select kind, detail, created_by from account_events where owner_id = ${U} order by id`).map((r) => ({ ...r }));
  const audits = async () => (await owner<{ action: string }[]>`select action from audit_log where owner_id = ${ADMIN} order by id`).map((r) => r.action);

  const clean = async () => {
    await owner`delete from account_events where owner_id in ${owner(USERS)}`;
    await owner`delete from subscriptions where owner_id in ${owner(USERS)}`;
    await owner`delete from account_status where owner_id in ${owner(USERS)}`;
    await owner`delete from pdf_usage where owner_id in ${owner(USERS)}`;
    await owner`delete from audit_log where owner_id in ${owner(USERS)}`;
  };

  beforeAll(async () => {
    await migrate(ownerUrl!, () => {});
    owner = postgres(ownerUrl!, { max: 1, onnotice: () => {} });
    [before] = await owner<{ user_id: string; set_at: Date }[]>`select user_id, set_at from super_admin`;
    await owner`delete from super_admin`;
    await owner`insert into super_admin (user_id) values (${ADMIN})`;
    await clean();
    au = await import("@/lib/data/admin-user");
    plan = await import("@/lib/data/plan");
  });
  afterAll(async () => {
    await clean();
    await owner`delete from super_admin`;
    if (before) await owner`insert into super_admin (user_id, set_at) values (${before.user_id}, ${before.set_at})`;
    await owner.end();
  });

  const pay = { userId: U, method: "bkash" as const, amountBdt: 500, reference: "8K3XQ2P1LM", note: null };

  test("activate: a period from now, 'activated' on the timeline, audited", async () => {
    const now = new Date();
    const a = await au.activatePlan(ADMIN, { ...pay, plan: "6m" }, null, now);
    expect(a.startsAt.getTime()).toBe(now.getTime());
    expect(a.endsAt.getTime() - now.getTime()).toBeGreaterThan(180 * DAY);
    expect(await plan.getEntitlement(U)).toMatchObject({ kind: "paid", plan: "6m" });
    const [ev] = await events();
    expect(ev).toMatchObject({ kind: "activated", created_by: ADMIN, detail: { plan: "6m", method: "bkash", amountBdt: 500 } });
    expect(await audits()).toEqual(["admin.activate"]);
  });

  test("renew while it runs: starts when the current period ends, 'renewed'", async () => {
    const [cur] = await owner<{ ends_at: Date }[]>`select ends_at from subscriptions where owner_id = ${U}`;
    const r = await au.activatePlan(ADMIN, { ...pay, plan: "12m", method: "cash", reference: null }, null);
    expect(r.startsAt.getTime()).toBe(cur.ends_at.getTime());
    expect((await events()).map((e) => e.kind)).toEqual(["activated", "renewed"]);
    const d = await au.adminUserDetail(ADMIN, U);
    expect(d.run?.endsAt.getTime()).toBe(r.endsAt.getTime());
    expect(d.payments).toHaveLength(2);
    // the next renewal would start after both
    expect(d.next["6m"].startsAt.getTime()).toBe(r.endsAt.getTime());
  });

  test("cancel: the current period and the queued renewal; free from now", async () => {
    expect(await au.cancelPlan(ADMIN, U, null)).toBe(2);
    expect(await plan.getEntitlement(U)).toMatchObject({ kind: "free", lastCancelled: true });
    expect((await events()).at(-1)).toMatchObject({ kind: "cancelled", detail: { periods: 2 } });
    // nothing left to cancel
    expect(await au.cancelPlan(ADMIN, U, null)).toBe(0);
    // a new activation after a cancel starts now, not at the cancelled end
    const now = new Date();
    expect((await au.activatePlan(ADMIN, { ...pay, plan: "6m" }, null, now)).startsAt.getTime()).toBe(now.getTime());
  });

  test("suspend with a reason, then lift it; repeating changes nothing", async () => {
    expect(await au.setSuspended(ADMIN, U, true, "পেমেন্ট ফেরত গেছে", null)).toBe(true);
    expect(await au.setSuspended(ADMIN, U, true, "আবার", null)).toBe(false);
    expect(await plan.getEntitlement(U)).toMatchObject({ kind: "suspended", reason: "পেমেন্ট ফেরত গেছে" });
    expect(await au.setSuspended(ADMIN, U, false, null, null)).toBe(true);
    expect(await plan.getEntitlement(U)).toMatchObject({ kind: "paid" });
    const kinds = (await events()).map((e) => e.kind);
    expect(kinds.slice(-2)).toEqual(["suspended", "unsuspended"]);
    expect((await audits()).slice(-2)).toEqual(["admin.suspend", "admin.unsuspend"]);
  });

  test("the detail page's facts: PDF counts and the timeline, newest first", async () => {
    await owner`insert into pdf_usage (owner_id, document_id) values (${U}, gen_random_uuid())`;
    const d = await au.adminUserDetail(ADMIN, U);
    expect(d.pdfs).toEqual({ thisMonth: 1, total: 1 });
    expect(d.events[0]).toMatchObject({ kind: "unsuspended", byAdmin: true });
    expect(d.suspended).toBe(false);
  });

  test("nobody else can make these changes, or read the page", async () => {
    expect(await fails(() => au.activatePlan(OTHER, { ...pay, userId: OTHER, plan: "12m" }, null))).toMatch(/row-level security/);
    expect(await fails(() => au.setSuspended(OTHER, U, true, "x", null))).toMatch(/row-level security/);
    expect(await au.cancelPlan(OTHER, U, null)).toBe(0); // sees no rows of U's to cancel
    expect(await fails(() => au.adminUserDetail(OTHER, U))).toMatch(/admin_profiles/);
    expect(await plan.getEntitlement(OTHER)).toMatchObject({ kind: "free" });
  });
});
