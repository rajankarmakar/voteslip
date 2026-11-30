// Applies db/migrations/*.sql in order, once each, using the OWNER role.
// Usage: bun run db:migrate            (uses DATABASE_URL_MIGRATE from .env.local)
//        MIGRATE_URL=... bun scripts/migrate.ts
import postgres from "postgres";
import { readdir } from "node:fs/promises";
import { join } from "node:path";

export async function migrate(url: string, log = console.log) {
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);
  const sql = postgres(url, { max: 1, ssl: local ? false : "require", onnotice: () => {} });
  try {
    await sql`create table if not exists _migrations (name text primary key, applied_at timestamptz not null default now())`;
    await sql`revoke all on _migrations from public`;
    const dir = join(import.meta.dir, "..", "db", "migrations");
    const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
    const done = new Set((await sql<{ name: string }[]>`select name from _migrations`).map((r) => r.name));
    for (const f of files) {
      if (done.has(f)) continue;
      const body = await Bun.file(join(dir, f)).text();
      await sql.begin(async (tx) => {
        await tx.unsafe(body);
        await tx`insert into _migrations (name) values (${f})`;
      });
      log(`applied ${f}`);
    }
    log("migrations up to date");
  } finally {
    await sql.end();
  }
}

if (import.meta.main) {
  const url = process.env.MIGRATE_URL ?? process.env.DATABASE_URL_MIGRATE;
  if (!url) {
    console.error("Set DATABASE_URL_MIGRATE (owner role) in .env.local");
    process.exit(1);
  }
  await migrate(url);
}
