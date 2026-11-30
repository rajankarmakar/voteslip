// One-command local database: `bun run db:setup`
// 1. starts the Docker Postgres (compose.yaml, port 5434)
// 2. runs migrations on the dev and test databases (owner role)
// 3. gives app_user a random password
// 4. writes DATABASE_URL, DATABASE_URL_MIGRATE, TEST_DATABASE_URL(_MIGRATE) into .env.local
// Safe to re-run. Secrets are written to .env.local only, never printed.
import { $ } from "bun";
import postgres from "postgres";
import { join } from "node:path";
import { migrate } from "./migrate";

const root = join(import.meta.dir, "..");
const HOST = "127.0.0.1:5434";
const OWNER = "voteslip_owner:local_dev_only_owner";
const ownerUrl = (db: string) => `postgres://${OWNER}@${HOST}/${db}`;

console.log("• starting Postgres (docker compose)…");
await $`docker compose up -d --wait db`.cwd(root).quiet();

for (const db of ["voteslip", "voteslip_test"]) {
  await migrate(ownerUrl(db), (m) => console.log(`• ${db}: ${m}`));
}

const password = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");
const sql = postgres(ownerUrl("voteslip"), { max: 1, onnotice: () => {} });
await sql.unsafe(`alter role app_user with password '${password}'`); // base64url: no quotes possible
await sql.end();
const appUrl = (db: string) => `postgres://app_user:${password}@${HOST}/${db}`;

const values: Record<string, string> = {
  DATABASE_URL: appUrl("voteslip"),
  DATABASE_URL_MIGRATE: ownerUrl("voteslip"),
  TEST_DATABASE_URL: appUrl("voteslip_test"),
  TEST_DATABASE_URL_MIGRATE: ownerUrl("voteslip_test"),
};

const envPath = join(root, ".env.local");
const file = Bun.file(envPath);
let text = (await file.exists()) ? await file.text() : await Bun.file(join(root, ".env.example")).text();
for (const [k, v] of Object.entries(values)) {
  const line = `${k}=${v}`;
  const re = new RegExp(`^${k}=.*$`, "m");
  text = re.test(text) ? text.replace(re, line) : `${text.trimEnd()}\n${line}\n`;
}
await Bun.write(envPath, text);
console.log("• wrote database URLs to .env.local");
console.log("✓ local database ready (postgres on 127.0.0.1:5434)");
