// Spec §15 tests #3 and #4 (+ append-only audit, read-only geo, withUser).
// Needs a THROWAWAY database: TEST_DATABASE_URL_MIGRATE=postgres://owner@host/db_test
// (`bun run db:setup` sets this up locally). If TEST_DATABASE_URL (app_user) is
// not given, the test sets a random app_user password: never run that against production.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import postgres from "postgres";
import { migrate } from "../../scripts/migrate";

const ownerUrl = process.env.TEST_DATABASE_URL_MIGRATE;
const A = "user_test_A";
const B = "user_test_B";

describe.skipIf(!ownerUrl)("tenant isolation (RLS)", () => {
  let owner: postgres.Sql;
  let app: postgres.Sql;
  let appUrl: string;
  let candA: string;
  let docA: string;

  /** Run fn as app_user inside a transaction with app.user_id = userId (or unset). */
  const as = <T>(userId: string | null, fn: (tx: postgres.TransactionSql) => Promise<T>) =>
    app.begin(async (tx) => {
      if (userId) await tx`select set_config('app.user_id', ${userId}, true)`;
      return fn(tx);
    }) as Promise<T>;

  beforeAll(async () => {
    await migrate(ownerUrl!, () => {});
    owner = postgres(ownerUrl!, { max: 1, onnotice: () => {} });
    if (process.env.TEST_DATABASE_URL) {
      appUrl = process.env.TEST_DATABASE_URL;
    } else {
      const pw = Buffer.from(crypto.getRandomValues(new Uint8Array(24))).toString("base64url");
      await owner.unsafe(`alter role app_user with password '${pw}'`);
      const u = new URL(ownerUrl!);
      u.username = "app_user";
      u.password = pw;
      appUrl = u.toString();
    }
    app = postgres(appUrl, { max: 2, onnotice: () => {} });

    // reset both test tenants through app_user (RLS limits each delete to that user's rows)
    for (const u of [A, B]) {
      await as(u, async (tx) => {
        await tx`delete from voter_documents`;
        await tx`delete from candidates`;
        await tx`delete from user_settings`;
      });
    }
    docA = await as(A, async (tx) => {
      const [d] = await tx`insert into voter_documents (owner_id, gender, r2_key, size_bytes)
        values (${A}, 'male', ${"u/" + A + "/pdf/" + crypto.randomUUID()}, 1000) returning id`;
      await tx`insert into voters (owner_id, document_id, serial_no, name, voter_no, page_no, bbox)
        values (${A}, ${d.id}, 1, 'ক', '1234567890123', 3, '{"x":0,"y":0,"w":1,"h":1}')`;
      const [c] = await tx`insert into candidates (owner_id, position, name) values (${A}, 'চেয়ারম্যান', 'খ') returning id`;
      candA = c.id;
      await tx`insert into image_uploads (owner_id, candidate_id, kind, content_type, size_bytes, r2_key)
        values (${A}, ${c.id}, 'photo', 'image/jpeg', 100, ${"u/" + A + "/photo/" + crypto.randomUUID()})`;
      await tx`insert into user_settings (owner_id, digits) values (${A}, 'en')`;
      return d.id as string;
    });
  });

  afterAll(async () => {
    await app?.end();
    await owner?.end();
  });

  test("app_user cannot bypass RLS", async () => {
    const [r] = await owner`select rolsuper, rolbypassrls from pg_roles where rolname = 'app_user'`;
    expect(r).toEqual({ rolsuper: false, rolbypassrls: false });
  });

  test("#3a user B sees 0 of A's rows", async () => {
    const counts = await as(B, async (tx) => {
      const out: Record<string, number> = {};
      for (const t of ["voter_documents", "voters", "candidates", "image_uploads", "user_settings"]) {
        const [{ n }] = await tx.unsafe(`select count(*)::int as n from ${t}`);
        out[t] = n;
      }
      return out;
    });
    expect(counts).toEqual({ voter_documents: 0, voters: 0, candidates: 0, image_uploads: 0, user_settings: 0 });
  });

  test("user A sees own rows", async () => {
    const [{ n }] = await as(A, (tx) => tx`select count(*)::int as n from voters`);
    expect(n).toBe(1);
  });

  test("#3b user B cannot insert a row owned by A", async () => {
    await expect(
      as(B, (tx) => tx`insert into candidates (owner_id, position, name) values (${A}, 'x', 'y')`),
    ).rejects.toThrow(/row-level security/);
  });

  test("#3c app.user_id unset → 0 rows", async () => {
    const [{ n }] = await as(null, (tx) => tx`select count(*)::int as n from voters`);
    expect(n).toBe(0);
  });

  test("user B cannot update or delete A's rows", async () => {
    const upd = await as(B, (tx) => tx`update candidates set name = 'hacked' returning id`);
    const del = await as(B, (tx) => tx`delete from voter_documents returning id`);
    expect(upd.length).toBe(0);
    expect(del.length).toBe(0);
  });

  test("user A cannot move a row to B (with check)", async () => {
    await expect(as(A, (tx) => tx`update candidates set owner_id = ${B}`)).rejects.toThrow(/row-level security/);
  });

  test("#4 voter pointing at another tenant's document → FK error", async () => {
    await expect(
      as(B, (tx) => tx`insert into voters (owner_id, document_id, serial_no, name, voter_no, page_no, bbox)
        values (${B}, ${docA}, 2, 'x', '1234567890', 1, '{"x":0,"y":0,"w":1,"h":1}')`),
    ).rejects.toThrow(/foreign key/);
  });

  test("#4 image upload pointing at another tenant's candidate → FK error", async () => {
    await expect(
      as(B, (tx) => tx`insert into image_uploads (owner_id, candidate_id, kind, content_type, size_bytes, r2_key)
        values (${B}, ${candA}, 'photo', 'image/jpeg', 100, ${"u/" + B + "/photo/" + crypto.randomUUID()})`),
    ).rejects.toThrow(/foreign key/);
  });

  test("pending image uploads cannot be edited in place (no UPDATE grant)", async () => {
    await expect(as(A, (tx) => tx`update image_uploads set r2_key = 'u/x/photo/y'`)).rejects.toThrow(/permission denied/);
  });

  test("audit_log is append-only for app_user", async () => {
    await as(A, (tx) => tx`insert into audit_log (owner_id, action) values (${A}, 'test')`);
    await expect(as(A, (tx) => tx`delete from audit_log`)).rejects.toThrow(/permission denied/);
    await expect(as(A, (tx) => tx`update audit_log set action = 'x'`)).rejects.toThrow(/permission denied/);
  });

  test("geo tables are read-only for app_user", async () => {
    await as(null, (tx) => tx`select count(*) from geo_division`);
    await expect(as(null, (tx) => tx`insert into geo_division (id, name_bn) values (999, 'x')`)).rejects.toThrow(
      /permission denied/,
    );
  });

  test("app_user cannot read the migrations table or create tables", async () => {
    await expect(as(null, (tx) => tx`select * from _migrations`)).rejects.toThrow(/permission denied/);
    await expect(as(null, (tx) => tx`create table evil (x int)`)).rejects.toThrow(/permission denied/);
  });

  test("withUser() scopes queries to the given user", async () => {
    process.env.DATABASE_URL = appUrl;
    const { withUser } = await import("../../lib/db/tenant");
    const { candidates } = await import("../../lib/db/schema");
    const rowsA = await withUser(A, (tx) => tx.select().from(candidates));
    const rowsB = await withUser(B, (tx) => tx.select().from(candidates));
    expect(rowsA.length).toBe(1);
    expect(rowsB.length).toBe(0);
    await expect(withUser("", async () => 1)).rejects.toThrow(/invalid user id/);
  });
});
