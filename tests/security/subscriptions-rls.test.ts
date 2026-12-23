// Migration 0021: subscriptions, account status, PDF usage, timeline, app settings and the one
// super admin. Proves in the database (not in app code) that a user cannot give themselves a
// plan or lift their own suspension, that only the seeded admin can, and that the admin still
// cannot see anyone's voter lists or files.
// Needs a THROWAWAY database, as tests/security/rls.test.ts.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import postgres from "postgres";
import { migrate } from "../../scripts/migrate";

const ownerUrl = process.env.TEST_DATABASE_URL_MIGRATE;
const A = "user_test_subs_A";
const B = "user_test_subs_B";
const ADMIN = "user_test_subs_ADMIN";
const USERS = [A, B, ADMIN];

describe.skipIf(!ownerUrl)("subscriptions and super admin (RLS)", () => {
  let owner: postgres.Sql;
  let app: postgres.Sql;
  let docA: string;

  /** Run fn as app_user inside a transaction with app.user_id = userId (or unset). */
  const as = <T>(userId: string | null, fn: (tx: postgres.TransactionSql) => Promise<T>) =>
    app.begin(async (tx) => {
      if (userId) await tx`select set_config('app.user_id', ${userId}, true)`;
      return fn(tx);
    }) as Promise<T>;

  const period = (owner_id: string, by: string) => ({
    owner_id,
    plan: "6m",
    starts_at: new Date("2026-12-01T00:00:00Z"),
    ends_at: new Date("2027-06-01T00:00:00Z"),
    amount_bdt: 1000,
    method: "bkash",
    created_by: by,
  });

  async function clean() {
    await owner`delete from account_events where owner_id in ${owner(USERS)}`;
    await owner`delete from subscriptions where owner_id in ${owner(USERS)}`;
    await owner`delete from account_status where owner_id in ${owner(USERS)}`;
    await owner`delete from pdf_usage where owner_id in ${owner(USERS)}`;
    await owner`update app_settings set price_6m_bdt = null, price_12m_bdt = null, bkash_number = null, updated_by = null`;
  }

  beforeAll(async () => {
    await migrate(ownerUrl!, () => {});
    owner = postgres(ownerUrl!, { max: 1, onnotice: () => {} });
    let appUrl = process.env.TEST_DATABASE_URL;
    if (!appUrl) {
      const pw = Buffer.from(crypto.getRandomValues(new Uint8Array(24))).toString("base64url");
      await owner.unsafe(`alter role app_user with password '${pw}'`);
      const u = new URL(ownerUrl!);
      u.username = "app_user";
      u.password = pw;
      appUrl = u.toString();
    }
    app = postgres(appUrl, { max: 2, onnotice: () => {} });
    await clean();
    // the seed's job: the owner role names the one admin
    await owner`insert into super_admin (user_id) values (${ADMIN})
      on conflict (singleton) do update set user_id = excluded.user_id, set_at = now()`;
    // a voter list of A's, which the admin must never see
    docA = await as(A, async (tx) => {
      await tx`delete from voter_documents`;
      await tx`delete from files`;
      const [pdf] = await tx`insert into files (owner_id, kind, status, r2_key, content_type, size_bytes)
        values (${A}, 'pdf', 'ready', ${"u/" + A + "/pdf/" + crypto.randomUUID()}, 'application/pdf', 1000) returning id`;
      const [d] = await tx`insert into voter_documents (owner_id, gender, file_id) values (${A}, 'female', ${pdf.id}) returning id`;
      await tx`insert into voters (owner_id, document_id, serial_no, read_serial, page_no, bbox)
        values (${A}, ${d.id}, 1, 1, 3, '{"x":0,"y":0,"w":1,"h":1}')`;
      return d.id as string;
    });
  });

  afterAll(async () => {
    if (owner) {
      await clean();
      await as(A, async (tx) => {
        await tx`delete from voter_documents`;
        await tx`delete from files`;
      });
      await owner`delete from super_admin where user_id = ${ADMIN}`;
    }
    await app?.end();
    await owner?.end();
  });

  test("the super admin table: one row at most, and the app cannot read or write it", async () => {
    // (a plain postgres.js query under expect().rejects never settles in bun test: catch it instead)
    const fails = async (q: () => Promise<unknown>) => {
      try {
        await q();
        return "";
      } catch (e) {
        return (e as Error).message;
      }
    };
    expect(await fails(() => owner`insert into super_admin (singleton, user_id) values (false, 'x')`)).toMatch(/check/);
    expect(await fails(() => owner`insert into super_admin (user_id) values ('someone_else')`)).toMatch(/duplicate key/);
    expect((await owner`select count(*)::int as n from super_admin`)[0].n).toBe(1);
    for (const u of [A, ADMIN, null]) {
      await expect(as(u, (tx) => tx`select * from super_admin`)).rejects.toThrow(/permission denied/);
      await expect(as(u, (tx) => tx`insert into super_admin (user_id) values (${A})`)).rejects.toThrow(/permission denied/);
    }
    await expect(as(ADMIN, (tx) => tx`update super_admin set user_id = ${A}`)).rejects.toThrow(/permission denied/);
  });

  test("is_super_admin() is true only for the seeded account", async () => {
    const check = (u: string | null) => as(u, async (tx) => (await tx`select is_super_admin() as ok`)[0].ok);
    expect(await check(ADMIN)).toBe(true);
    expect(await check(A)).toBe(false);
    expect(await check(null)).toBe(false);
  });

  test("a user cannot give themselves a plan, lift a suspension or write their timeline", async () => {
    await expect(as(A, (tx) => tx`insert into subscriptions ${tx(period(A, A))}`)).rejects.toThrow(/row-level security/);
    await expect(
      as(A, (tx) => tx`insert into account_status (owner_id, suspended, updated_by) values (${A}, false, ${A})`),
    ).rejects.toThrow(/row-level security/);
    await expect(
      as(A, (tx) => tx`insert into account_events (owner_id, kind, created_by) values (${A}, 'activated', ${A})`),
    ).rejects.toThrow(/row-level security/);
    await expect(as(A, (tx) => tx`update app_settings set price_6m_bdt = 1, updated_by = ${A}`)).resolves.toHaveLength(0);
    expect((await owner`select price_6m_bdt from app_settings`)[0].price_6m_bdt).toBeNull();
  });

  test("the admin activates, suspends and writes the timeline, signed as itself", async () => {
    // signing as someone else is refused, even for the admin
    await expect(as(ADMIN, (tx) => tx`insert into subscriptions ${tx(period(A, B))}`)).rejects.toThrow(/row-level security/);

    const sub = await as(ADMIN, async (tx) => {
      const [s] = await tx`insert into subscriptions ${tx(period(A, ADMIN))} returning id`;
      await tx`insert into account_events (owner_id, kind, subscription_id, created_by, detail)
        values (${A}, 'activated', ${s.id}, ${ADMIN}, ${tx.json({ plan: "6m", method: "bkash" })})`;
      await tx`insert into account_status (owner_id, suspended, reason, updated_by) values (${B}, true, 'test', ${ADMIN})`;
      return s.id as string;
    });

    // A sees their own plan and timeline; B sees neither of A's
    expect([...(await as(A, (tx) => tx`select id from subscriptions`))]).toEqual([{ id: sub }]);
    expect((await as(A, (tx) => tx`select kind from account_events`)).map((r) => r.kind)).toEqual(["activated"]);
    expect(await as(B, (tx) => tx`select id from subscriptions`)).toHaveLength(0);
    expect(await as(B, (tx) => tx`select id from account_events`)).toHaveLength(0);
    // B sees why they are suspended, and cannot lift it
    expect([...(await as(B, (tx) => tx`select suspended, reason from account_status`))]).toEqual([{ suspended: true, reason: "test" }]);
    expect(await as(B, (tx) => tx`update account_status set suspended = false, updated_by = ${B} returning owner_id`)).toHaveLength(0);

    // A user cannot cancel or extend their own period; the admin can cancel
    expect(await as(A, (tx) => tx`update subscriptions set cancelled_at = now(), cancelled_by = ${A} returning id`)).toHaveLength(0);
    await expect(as(ADMIN, (tx) => tx`update subscriptions set ends_at = now()`)).rejects.toThrow(/permission denied/);
    await expect(as(ADMIN, (tx) => tx`delete from subscriptions`)).rejects.toThrow(/permission denied/);
    expect(await as(ADMIN, (tx) => tx`update subscriptions set cancelled_at = now(), cancelled_by = ${ADMIN} where id = ${sub} returning id`)).toHaveLength(1);

    // the admin sets prices
    await as(ADMIN, (tx) => tx`update app_settings set price_6m_bdt = 1500, bkash_number = '01700000000', updated_by = ${ADMIN}, updated_at = now()`);
    expect([...(await as(A, (tx) => tx`select price_6m_bdt, bkash_number from app_settings`))]).toEqual([{ price_6m_bdt: 1500, bkash_number: "01700000000" }]);
    expect(await as(null, (tx) => tx`select * from app_settings`)).toHaveLength(0); // not signed in: nothing
  });

  test("PDF use: a user records only their own, and can never lower the count", async () => {
    await as(A, (tx) => tx`insert into pdf_usage (owner_id, document_id) values (${A}, ${docA})`);
    await expect(as(A, (tx) => tx`insert into pdf_usage (owner_id, document_id) values (${B}, ${docA})`)).rejects.toThrow(/row-level security/);
    await expect(as(A, (tx) => tx`delete from pdf_usage`)).rejects.toThrow(/permission denied/);
    await expect(as(A, (tx) => tx`update pdf_usage set at = now() - interval '40 days'`)).rejects.toThrow(/permission denied/);
    expect(await as(B, (tx) => tx`select id from pdf_usage`)).toHaveLength(0);
    expect(await as(ADMIN, (tx) => tx`select owner_id from pdf_usage where owner_id = ${A}`)).toHaveLength(1);
  });

  test("the admin sees accounts, never voter data", async () => {
    expect(await as(A, (tx) => tx`select id from voter_documents`)).toHaveLength(1);
    expect(await as(ADMIN, (tx) => tx`select id from voter_documents where owner_id = ${A}`)).toHaveLength(0);
    expect(await as(ADMIN, (tx) => tx`select id from voters where owner_id = ${A}`)).toHaveLength(0);
    expect(await as(ADMIN, (tx) => tx`select id from files where owner_id = ${A}`)).toHaveLength(0);
    expect(await as(ADMIN, (tx) => tx`select owner_id from user_settings where owner_id = ${A}`)).toHaveLength(0);
  });
});
