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
  let docA: string;
  let pdfA: string;
  let imageA: string;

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
        await tx`delete from files`;
        await tx`delete from user_settings`;
      });
    }
    ({ docA, pdfA, imageA } = await as(A, async (tx) => {
      const [pdf] = await tx`insert into files (owner_id, kind, status, r2_key, content_type, size_bytes)
        values (${A}, 'pdf', 'ready', ${"u/" + A + "/pdf/" + crypto.randomUUID()}, 'application/pdf', 1000) returning id`;
      const [image] = await tx`insert into files (owner_id, kind, status, r2_key, content_type, size_bytes)
        values (${A}, 'image', 'ready', ${"u/" + A + "/image/" + crypto.randomUUID()}, 'image/jpeg', 100) returning id`;
      const [d] = await tx`insert into voter_documents (owner_id, gender, file_id, poster_file_id)
        values (${A}, 'male', ${pdf.id}, ${image.id}) returning id`;
      await tx`insert into voters (owner_id, document_id, serial_no, read_serial, page_no, bbox)
        values (${A}, ${d.id}, 1, 1, 3, '{"x":0,"y":0,"w":1,"h":1}')`;
      await tx`insert into user_settings (owner_id, digits) values (${A}, 'en')`;
      return { docA: d.id as string, pdfA: pdf.id as string, imageA: image.id as string };
    }));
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
      for (const t of ["voter_documents", "voters", "files", "user_settings"]) {
        const [{ n }] = await tx.unsafe(`select count(*)::int as n from ${t}`);
        out[t] = n;
      }
      return out;
    });
    expect(counts).toEqual({ voter_documents: 0, voters: 0, files: 0, user_settings: 0 });
  });

  test("user A sees own rows", async () => {
    const [{ n }] = await as(A, (tx) => tx`select count(*)::int as n from voters`);
    expect(n).toBe(1);
  });

  test("#3b user B cannot insert a row owned by A", async () => {
    await expect(
      as(B, (tx) => tx`insert into voter_documents (owner_id, gender, file_id)
        values (${A}, 'male', ${pdfA})`),
    ).rejects.toThrow(/row-level security/);
  });

  test("#3c app.user_id unset → 0 rows", async () => {
    const [{ n }] = await as(null, (tx) => tx`select count(*)::int as n from voters`);
    expect(n).toBe(0);
  });

  test("user B cannot update or delete A's rows", async () => {
    const upd = await as(B, (tx) => tx`update voter_documents set area_name = 'hacked' returning id`);
    const del = await as(B, (tx) => tx`delete from voter_documents returning id`);
    expect(upd.length).toBe(0);
    expect(del.length).toBe(0);
  });

  test("user A cannot move a row to B (with check)", async () => {
    await expect(as(A, (tx) => tx`update user_settings set owner_id = ${B}`)).rejects.toThrow(/row-level security/);
  });

  test("#4 voter pointing at another tenant's document → FK error", async () => {
    await expect(
      as(B, (tx) => tx`insert into voters (owner_id, document_id, serial_no, read_serial, page_no, bbox)
        values (${B}, ${docA}, 2, 2, 1, '{"x":0,"y":0,"w":1,"h":1}')`),
    ).rejects.toThrow(/foreign key/);
  });

  test("a list on another tenant's gallery PDF or poster → FK error (migration 0016)", async () => {
    await expect(
      as(B, (tx) => tx`insert into voter_documents (owner_id, gender, file_id) values (${B}, 'male', ${pdfA})`),
    ).rejects.toThrow(/foreign key/);
    await expect(
      as(B, async (tx) => {
        const [f] = await tx`insert into files (owner_id, kind, status, r2_key, content_type, size_bytes)
          values (${B}, 'pdf', 'ready', ${"u/" + B + "/pdf/" + crypto.randomUUID()}, 'application/pdf', 1) returning id`;
        await tx`insert into voter_documents (owner_id, gender, file_id, poster_file_id) values (${B}, 'male', ${f.id}, ${imageA})`;
      }),
    ).rejects.toThrow(/foreign key/);
  });

  test("a PDF still used by a list cannot be deleted; deleting a poster image takes it off", async () => {
    await expect(as(A, (tx) => tx`delete from files where id = ${pdfA}`)).rejects.toThrow(/foreign key/);
    await as(A, async (tx) => {
      // inside a transaction that is rolled back: the fixture stays
      await tx`savepoint s`;
      await tx`delete from files where id = ${imageA}`;
      const [d] = await tx`select owner_id, poster_file_id from voter_documents where id = ${docA}`;
      expect(d).toEqual({ owner_id: A, poster_file_id: null }); // only the poster column is cleared
      await tx`rollback to savepoint s`;
    });
  });

  test("public QR lookup returns only the poster key, for one exact code", async () => {
    const [{ qr_code }] = await owner`update voter_documents set status = 'uploaded' where id = ${docA} returning qr_code`;
    // No tenant set: the list itself stays invisible, the function answers for that code only.
    const [{ n }] = await as(null, (tx) => tx`select count(*)::int as n from voter_documents where qr_code = ${qr_code}`);
    expect(n).toBe(0);
    const rows = await as(null, (tx) => tx`select * from poster_for_code(${qr_code})`);
    expect(rows.length).toBe(1);
    expect(Object.keys(rows[0])).toEqual(["poster_key"]);
    for (const probe of ["%", ".*", qr_code.slice(0, 15), qr_code.toUpperCase()]) {
      expect((await as(null, (tx) => tx`select * from poster_for_code(${probe})`)).length).toBe(0);
    }
  });

  test("voters hold box positions and serials only: no voter text column exists (migration 0012)", async () => {
    const cols = await owner`select column_name from information_schema.columns
      where table_schema = 'public' and table_name = 'voters' order by column_name`;
    expect(cols.map((c) => c.column_name)).toEqual(["bbox", "document_id", "id", "migrated", "owner_id", "page_no", "read_serial", "serial_no"]);
  });

  test("removed features' tables are gone (migration 0011)", async () => {
    const rows = await owner`select table_name from information_schema.tables
      where table_schema = 'public' and table_name in ('candidates', 'company_profile', 'slip_formats', 'export_log')`;
    expect(rows.length).toBe(0);
  });

  test("a file's storage key, owner and kind cannot be changed (column UPDATE grants)", async () => {
    await expect(as(A, (tx) => tx`update files set r2_key = 'u/x/pdf/y'`)).rejects.toThrow(/permission denied/);
    await expect(as(A, (tx) => tx`update files set owner_id = ${B}`)).rejects.toThrow(/permission denied/);
    await expect(as(A, (tx) => tx`update files set kind = 'image'`)).rejects.toThrow(/permission denied/);
  });

  test("image_uploads is gone; lists keep no storage key of their own (migration 0016)", async () => {
    expect((await owner`select 1 from information_schema.tables where table_schema = 'public' and table_name = 'image_uploads'`).length).toBe(0);
    const cols = (await owner`select column_name from information_schema.columns
      where table_schema = 'public' and table_name = 'voter_documents'`).map((c) => c.column_name);
    for (const gone of ["r2_key", "poster_key", "size_bytes", "sha256"]) expect(cols).not.toContain(gone);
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
    const { userSettings } = await import("../../lib/db/schema");
    const rowsA = await withUser(A, (tx) => tx.select().from(userSettings));
    const rowsB = await withUser(B, (tx) => tx.select().from(userSettings));
    expect(rowsA.length).toBe(1);
    expect(rowsB.length).toBe(0);
    await expect(withUser("", async () => 1)).rejects.toThrow(/invalid user id/);
  });
});
