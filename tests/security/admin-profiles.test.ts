// SaaS PR 5: what the admin's users list may read. admin_profiles() (0022) gives the admin name
// and phone only, and refuses everyone else; adminFacts reads plans, status and PDF counts as
// the admin. The admin row the test database had before is put back afterwards.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import postgres from "postgres";
import { migrate } from "../../scripts/migrate";

const ownerUrl = process.env.TEST_DATABASE_URL_MIGRATE;
const ADMIN = "user_test_prof_ADMIN";
const A = "user_test_prof_A";
const B = "user_test_prof_B";
const USERS = [ADMIN, A, B];

describe.skipIf(!process.env.TEST_DATABASE_URL || !ownerUrl)("admin profiles and facts", () => {
  let owner: postgres.Sql;
  let app: postgres.Sql;
  let before: { user_id: string; set_at: Date } | undefined;

  /** As a signed-in user (app_user, app.user_id set), like withUser. */
  const as = <T,>(u: string, fn: (tx: postgres.TransactionSql) => Promise<T>) =>
    app.begin(async (tx) => {
      await tx`select set_config('app.user_id', ${u}, true)`;
      return fn(tx);
    }) as Promise<T>;

  /** The error message, or "" if it worked (expect().rejects on a postgres.js query hangs bun test). */
  const fails = async (q: () => Promise<unknown>) => {
    try {
      await q();
      return "";
    } catch (e) {
      return (e as Error).message;
    }
  };

  const clean = async () => {
    await owner`delete from user_settings where owner_id in ${owner(USERS)}`;
    await owner`delete from subscriptions where owner_id in ${owner(USERS)}`;
    await owner`delete from account_status where owner_id in ${owner(USERS)}`;
    await owner`delete from pdf_usage where owner_id in ${owner(USERS)}`;
  };

  beforeAll(async () => {
    await migrate(ownerUrl!, () => {});
    owner = postgres(ownerUrl!, { max: 1, onnotice: () => {} });
    app = postgres(process.env.TEST_DATABASE_URL!, { max: 2, onnotice: () => {} });
    [before] = await owner<{ user_id: string; set_at: Date }[]>`select user_id, set_at from super_admin`;
    await owner`delete from super_admin`;
    await owner`insert into super_admin (user_id) values (${ADMIN})`;
    await clean();
    await owner`insert into user_settings (owner_id, full_name, phone, address, slip_line1)
      values (${A}, 'নাম এ', '01700000001', 'ঠিকানা এ', 'স্লিপের লেখা'), (${B}, null, null, null, 'অন্য লেখা')`;
    await owner`insert into subscriptions (owner_id, plan, starts_at, ends_at, amount_bdt, method, created_by)
      values (${A}, '6m', now() - interval '1 day', now() + interval '180 days', 500, 'bkash', ${ADMIN})`;
    await owner`insert into pdf_usage (owner_id, document_id) values (${B}, gen_random_uuid()), (${B}, gen_random_uuid())`;
  });
  afterAll(async () => {
    await clean();
    await owner`delete from super_admin`;
    if (before) await owner`insert into super_admin (user_id, set_at) values (${before.user_id}, ${before.set_at})`;
    await app.end();
    await owner.end();
  });

  test("the admin gets name and phone only, for every user", async () => {
    const rows = await as(ADMIN, (tx) => tx`select * from admin_profiles() where owner_id in ${tx([A, B])} order by owner_id`);
    expect(rows.map((r) => ({ ...r }))).toEqual([
      { owner_id: A, full_name: "নাম এ", phone: "01700000001" },
      { owner_id: B, full_name: null, phone: null },
    ]);
  });

  test("anyone else is refused, signed in or not", async () => {
    expect(await fails(() => as(A, (tx) => tx`select * from admin_profiles()`))).toMatch(/only the super admin/);
    expect(await fails(() => app`select * from admin_profiles()`)).toMatch(/only the super admin/);
  });

  test("the admin still can't read user_settings itself (address, slip text)", async () => {
    expect(await as(ADMIN, (tx) => tx`select owner_id from user_settings where owner_id in ${tx([A, B])}`)).toHaveLength(0);
  });

  test("adminFacts: plans, profiles and this month's PDFs, read as the admin", async () => {
    const { adminFacts } = await import("@/lib/data/admin-users");
    const f = await adminFacts(ADMIN, new Date());
    expect(f.profiles.get(A)).toEqual({ name: "নাম এ", phone: "01700000001" });
    expect(f.payments.filter((p) => p.ownerId === A)).toHaveLength(1);
    expect(f.used.get(B)).toBe(2);
    // a non-admin running it gets nothing of anyone's (the function refuses)
    expect(await fails(() => adminFacts(A, new Date()))).toMatch(/admin_profiles/);
  });
});
