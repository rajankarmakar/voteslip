// SaaS PR 4: the seed sets THE super admin (scripts/admin-seed setSuperAdmin, owner role) and
// the app's check (lib/data/admin isSuperAdmin) agrees with is_super_admin(). The admin row the test
// database had before is put back afterwards.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import postgres from "postgres";
import { setSuperAdmin } from "../../scripts/admin-seed";

const ownerUrl = process.env.TEST_DATABASE_URL_MIGRATE;
const ONE = "user_test_seed_ONE";
const TWO = "user_test_seed_TWO";

describe.skipIf(!process.env.TEST_DATABASE_URL || !ownerUrl)("super admin seed and access check", () => {
  let owner: postgres.Sql;
  let admin: typeof import("@/lib/data/admin");
  let before: { user_id: string; set_at: Date } | undefined;

  const current = async () => (await owner<{ user_id: string }[]>`select user_id from super_admin`).map((r) => r.user_id);

  beforeAll(async () => {
    owner = postgres(ownerUrl!, { max: 1, onnotice: () => {} });
    [before] = await owner<{ user_id: string; set_at: Date }[]>`select user_id, set_at from super_admin`;
    await owner`delete from super_admin`;
    admin = await import("@/lib/data/admin");
  });
  afterAll(async () => {
    await owner`delete from super_admin`;
    if (before) await owner`insert into super_admin (user_id, set_at) values (${before.user_id}, ${before.set_at})`;
    await owner.end();
  });

  test("no admin yet: nobody is one", async () => {
    expect(await admin.isSuperAdmin(ONE)).toBe(false);
  });

  test("seeding sets one admin; seeding again is a no-op", async () => {
    expect(await setSuperAdmin(owner, ONE)).toEqual({ changed: true, replaced: false });
    expect(await current()).toEqual([ONE]);
    expect(await setSuperAdmin(owner, ONE)).toEqual({ changed: false, replaced: false });
    expect(await admin.isSuperAdmin(ONE)).toBe(true);
    expect(await admin.isSuperAdmin(TWO)).toBe(false);
  });

  test("seeding another account replaces the admin: still exactly one", async () => {
    expect(await setSuperAdmin(owner, TWO)).toEqual({ changed: true, replaced: true });
    expect(await current()).toEqual([TWO]);
    expect(await admin.isSuperAdmin(TWO)).toBe(true);
  });
});
