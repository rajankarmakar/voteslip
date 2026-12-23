// SaaS PR 7: prices and payment numbers (lib/data/admin-settings) and the activity log
// (lib/data/admin-log), on the real database. Each save keeps what changed (0023); the log
// merges user actions and saves, filters by kind and user, leaves reminders out, and is
// read-only. The admin row and the settings the test database had are put back afterwards.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import postgres from "postgres";
import { migrate } from "../../scripts/migrate";

const ownerUrl = process.env.TEST_DATABASE_URL_MIGRATE;
const ADMIN = "user_test_log_ADMIN";
const U = "user_test_log_U";
const V = "user_test_log_V";
const USERS = [ADMIN, U, V];

describe.skipIf(!process.env.TEST_DATABASE_URL || !ownerUrl)("settings history and the activity log", () => {
  let owner: postgres.Sql;
  let app: postgres.Sql;
  let before: { user_id: string; set_at: Date } | undefined;
  let settingsBefore: Record<string, unknown>;
  let historyBefore: number;
  let st: typeof import("@/lib/data/admin-settings");
  let log: typeof import("@/lib/data/admin-log");
  let au: typeof import("@/lib/data/admin-user");

  const fails = async (q: () => Promise<unknown>) => {
    try {
      await q();
      return "";
    } catch (e) {
      const err = e as Error & { cause?: Error };
      return `${err.message} ${err.cause?.message ?? ""}`;
    }
  };
  const as = <T,>(u: string, fn: (tx: postgres.TransactionSql) => Promise<T>) =>
    app.begin(async (tx) => {
      await tx`select set_config('app.user_id', ${u}, true)`;
      return fn(tx);
    }) as Promise<T>;

  const clean = async () => {
    await owner`delete from account_events where owner_id in ${owner(USERS)}`;
    await owner`delete from subscriptions where owner_id in ${owner(USERS)}`;
    await owner`delete from account_status where owner_id in ${owner(USERS)}`;
    await owner`delete from audit_log where owner_id in ${owner(USERS)}`;
    await owner`delete from app_settings_history where changed_by in ${owner(USERS)}`;
  };

  beforeAll(async () => {
    await migrate(ownerUrl!, () => {});
    owner = postgres(ownerUrl!, { max: 1, onnotice: () => {} });
    app = postgres(process.env.TEST_DATABASE_URL!, { max: 2, onnotice: () => {} });
    [before] = await owner<{ user_id: string; set_at: Date }[]>`select user_id, set_at from super_admin`;
    [settingsBefore] = await owner`select price_6m_bdt, price_12m_bdt, bkash_number, contact_phone, payment_note, updated_by from app_settings`;
    historyBefore = (await owner`select count(*)::int as n from app_settings_history`)[0].n;
    await owner`delete from super_admin`;
    await owner`insert into super_admin (user_id) values (${ADMIN})`;
    await owner`update app_settings set price_6m_bdt = null, price_12m_bdt = null, bkash_number = null, contact_phone = null, payment_note = null`;
    await clean();
    st = await import("@/lib/data/admin-settings");
    log = await import("@/lib/data/admin-log");
    au = await import("@/lib/data/admin-user");
  });
  afterAll(async () => {
    await clean();
    await owner`update app_settings set ${owner(settingsBefore)}`;
    await owner`delete from super_admin`;
    if (before) await owner`insert into super_admin (user_id, set_at) values (${before.user_id}, ${before.set_at})`;
    await app.end();
    await owner.end();
  });

  const empty = { price6mBdt: null, price12mBdt: null, bkashNumber: null, contactPhone: null, paymentNote: null };

  test("a save keeps what changed; saving the same again writes nothing", async () => {
    expect(await st.saveAppSettings(ADMIN, { ...empty, price6mBdt: 500, bkashNumber: "01712345678" })).toEqual(["price6mBdt", "bkashNumber"]);
    expect(await st.saveAppSettings(ADMIN, { ...empty, price6mBdt: 500, bkashNumber: "01712345678" })).toEqual([]);
    expect(await st.saveAppSettings(ADMIN, { ...empty, price6mBdt: 600, bkashNumber: "01712345678" })).toEqual(["price6mBdt"]);
    const h = await owner`select changes, changed_by from app_settings_history where changed_by = ${ADMIN} order by id`;
    expect(h.map((r) => r.changes)).toEqual([{ price6mBdt: [null, 500], bkashNumber: [null, "01712345678"] }, { price6mBdt: [500, 600] }]);
    // every signed-in user reads the prices (the Upgrade page)
    expect(await st.getAppSettings(U)).toMatchObject({ price6mBdt: 600, bkashNumber: "01712345678", freePdfsPerMonth: 3 });
  });

  test("nobody else can save, see the history, or change it; the admin can't rewrite it either", async () => {
    expect(await fails(() => st.saveAppSettings(U, { ...empty, price6mBdt: 1 }))).toMatch(/row-level security|permission denied|0 rows|history/);
    expect(await as(U, (tx) => tx`select id from app_settings_history`)).toHaveLength(0);
    expect(await fails(() => as(ADMIN, (tx) => tx`update app_settings_history set changes = '{"x":[1,2]}'`))).toMatch(/permission denied/);
    expect(await fails(() => as(ADMIN, (tx) => tx`delete from app_settings_history`))).toMatch(/permission denied/);
    expect(await fails(() => as(ADMIN, (tx) => tx`insert into app_settings_history (changed_by, changes) values (${U}, '{"x":[1,2]}')`))).toMatch(
      /row-level security/,
    );
  });

  test("the log: user actions and saves, newest first, with the payment's reference", async () => {
    await au.activatePlan(ADMIN, { userId: U, plan: "6m", method: "bkash", amountBdt: 600, reference: "TRX1", note: null });
    await au.setSuspended(ADMIN, V, true, "ভুয়া তথ্য");
    // reminders are the user's, not activity
    await owner`insert into account_events (owner_id, kind) values (${U}, 'reminder_7d')`;
    const all = await log.adminLog(ADMIN, { type: "all", ownerIds: null, limit: 50, offset: 0 });
    const mine = all.rows.filter((r) => r.ownerId === null ? r.src === "settings" : USERS.includes(r.ownerId));
    expect(mine.slice(0, 2).map((r) => [r.kind, r.ownerId])).toEqual([
      ["suspended", V],
      ["activated", U],
    ]);
    expect(mine.find((r) => r.kind === "activated")?.reference).toBe("TRX1");
    expect(all.rows.some((r) => r.kind.startsWith("reminder"))).toBe(false);
    expect(all.rows.filter((r) => r.src === "settings").length).toBeGreaterThanOrEqual(2);
  });

  test("filters: by kind, by user (which leaves out saves), and pages", async () => {
    const q = (type: import("@/lib/data/admin-log").LogType, ownerIds: string[] | null, limit = 50, offset = 0) =>
      log.adminLog(ADMIN, { type, ownerIds, limit, offset });
    expect((await q("status", [V])).rows.map((r) => r.kind)).toEqual(["suspended"]);
    expect((await q("plan", [V])).rows).toEqual([]);
    expect((await q("all", [U])).rows.map((r) => r.kind)).toEqual(["activated"]);
    expect((await q("settings", [U])).total).toBe(0);
    expect((await q("all", [])).total).toBe(0);
    const s = await q("settings", null, 1, 0);
    expect(s.rows).toHaveLength(1);
    expect(s.total).toBe(historyBefore + 2);
    expect((await q("settings", null, 1, 1)).rows[0].id).not.toBe(s.rows[0].id);
  });

  test("a non-admin's log shows only their own timeline, never saves", async () => {
    const r = await log.adminLog(U, { type: "all", ownerIds: null, limit: 50, offset: 0 });
    expect(r.rows.every((x) => x.ownerId === U)).toBe(true);
  });
});
