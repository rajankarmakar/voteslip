// `bun start`: production launcher.
//
// Railway (zero-config): DATABASE_URL is the Postgres OWNER url. Before Next.js starts this
//   1. applies migrations under an advisory lock,
//   2. gives app_user a password (kept in the owner-only `_launcher` table),
//   3. fills CRON_SECRET / IP_HASH_SALT / APP_ORIGIN when they are not set,
//   4. runs Next.js as app_user (NOBYPASSRLS), with every owner credential removed from its env,
//   5. sets the Railway Bucket's CORS rule for APP_ORIGIN (when a Railway Bucket is configured),
//   6. calls /api/cron/purge about once a day (one replica per day claims the run).
// Locally and in CI, DATABASE_URL is already app_user: steps 1, 2 and 6 are skipped.
//
// Extra args go to `next start`, e.g. `bun run start -p 3000`.
import postgres from "postgres";
import { sslFor } from "../lib/db/ssl";
import { storageConfig } from "../lib/storage-config";
import { appOrigin, appUrlFrom, applyStorageCors, childEnv, claimPurge, isOwnerUrl, prepareDatabase, releasePurge } from "./launcher";

const log = (m: string) => console.log(`[launcher] ${m}`);
const env = process.env;
const set: Record<string, string | undefined> = { APP_ORIGIN: appOrigin(env) };

const ownerUrl = env.DATABASE_URL && isOwnerUrl(env.DATABASE_URL) ? env.DATABASE_URL : undefined;
if (!env.DATABASE_URL) log("DATABASE_URL is not set; starting without a database");

if (ownerUrl) {
  const p = await prepareDatabase(ownerUrl, log);
  set.DATABASE_URL = appUrlFrom(ownerUrl, p.appPassword);
  set.CRON_SECRET = env.CRON_SECRET || p.cronSecret;
  set.IP_HASH_SALT = env.IP_HASH_SALT || p.ipHashSalt;
}

await applyStorageCors(storageConfig(env), set.APP_ORIGIN, log);

const args = process.argv.slice(2);
// `bun run next` runs node_modules/.bin/next exactly as the old `"start": "next start"` did.
const child = Bun.spawn([process.execPath, "run", "next", "start", ...args], {
  env: childEnv(env, set),
  stdio: ["inherit", "inherit", "inherit"],
});
let stopping = false;
for (const sig of ["SIGTERM", "SIGINT"] as const) {
  process.on(sig, () => {
    stopping = true;
    child.kill(sig);
  });
}

// ---- daily purge (replaces the Vercel cron in vercel.json)
let timer: ReturnType<typeof setInterval> | undefined;
let owner: postgres.Sql | undefined;
if (ownerUrl) {
  owner = postgres(ownerUrl, { max: 1, ssl: sslFor(ownerUrl), idle_timeout: 60, onnotice: () => {} });
  const portArg = args.findIndex((a) => a === "-p" || a === "--port");
  const port = (portArg >= 0 ? args[portArg + 1] : undefined) ?? env.PORT ?? "3000";
  const tick = async () => {
    try {
      if (!(await claimPurge(owner!))) return;
    } catch (e) {
      log(`purge claim failed: ${(e as Error).message}`);
      return;
    }
    try {
      const res = await fetch(`http://localhost:${port}/api/cron/purge`, {
        headers: { authorization: `Bearer ${set.CRON_SECRET}` },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      log(`purge done: ${await res.text()}`);
    } catch (e) {
      log(`purge failed, will retry: ${(e as Error).message}`);
      await releasePurge(owner!).catch(() => {});
    }
  };
  setTimeout(tick, 2 * 60_000); // give Next.js time to boot
  timer = setInterval(tick, 60 * 60_000); // hourly check; runs at most once per ~day
}

const code = await child.exited;
if (timer) clearInterval(timer);
await owner?.end({ timeout: 5 });
process.exit(stopping ? 0 : code); // a requested shutdown (redeploy) is not a crash
