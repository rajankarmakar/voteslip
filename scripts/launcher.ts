// Pieces of the `bun start` launcher (scripts/start.ts), kept separate so they can be tested.
import postgres from "postgres";
import { createHash, createHmac, pbkdf2Sync } from "node:crypto";
import { PutBucketCorsCommand, S3Client } from "@aws-sdk/client-s3";
import { sslFor } from "../lib/db/ssl";
import { corsRules, type StorageConfig } from "../lib/storage-config";
import { migrate } from "./migrate";

export const APP_ROLE = "app_user";

type Env = Record<string, string | undefined>;

/**
 * Railway (zero-config) hands the app the Postgres OWNER url as DATABASE_URL. Locally and in
 * CI, DATABASE_URL is already app_user (bun run setup), and the launcher leaves it alone.
 */
export function isOwnerUrl(url: string): boolean {
  return decodeURIComponent(new URL(url).username) !== APP_ROLE;
}

/** Same host and database as the owner url, logged in as app_user instead. */
export function appUrlFrom(ownerUrl: string, password: string): string {
  const u = new URL(ownerUrl);
  u.username = APP_ROLE;
  u.password = password;
  return u.toString();
}

/** Owner credentials Railway may inject next to DATABASE_URL. Next.js must never see them. */
const OWNER_VARS = [
  "DATABASE_URL_MIGRATE",
  "MIGRATE_URL",
  "DATABASE_PUBLIC_URL",
  "PGHOST",
  "PGPORT",
  "PGUSER",
  "PGPASSWORD",
  "PGDATABASE",
  "POSTGRES_USER",
  "POSTGRES_PASSWORD",
  "POSTGRES_DB",
];

/** Environment for the Next.js process: owner credentials removed, `set` applied on top. */
export function childEnv(env: Env, set: Env): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries({ ...env, ...set })) {
    if (v !== undefined && !OWNER_VARS.includes(k)) out[k] = v;
  }
  return out;
}

/** APP_ORIGIN as configured, else derived from Railway's public domain. */
export function appOrigin(env: Env): string | undefined {
  if (env.APP_ORIGIN) return env.APP_ORIGIN;
  if (env.RAILWAY_PUBLIC_DOMAIN) return `https://${env.RAILWAY_PUBLIC_DOMAIN}`;
  return undefined;
}

/** Memory one slip worker may use (measured peak ~330 MB in the 1M run, docs/SCALE.md). */
export const WORKER_BYTES = 400 * 1024 * 1024;
/** Memory kept for Next.js and the launcher itself. */
export const APP_RESERVE_BYTES = 512 * 1024 * 1024;
const MAX_WORKERS = 8;

export type Machine = { cpus: number; memBytes: number };

/**
 * How many slip workers (scripts/worker.ts) to run: SLIP_WORKERS when set (0 turns them off),
 * else the smallest of: one per CPU leaving one for Next.js; what fits in memory after Next.js's
 * share; 8. Never fewer than 1 (a small box still makes slips, slowly).
 */
export function workerCount(env: Env, m: Machine): number {
  const set = env.SLIP_WORKERS?.trim();
  if (set) {
    const n = Number(set);
    if (Number.isInteger(n) && n >= 0 && n <= 64) return n;
  }
  const byCpu = Math.floor(m.cpus) - 1;
  const byMem = Math.floor((m.memBytes - APP_RESERVE_BYTES) / WORKER_BYTES);
  return Math.max(1, Math.min(MAX_WORKERS, byCpu, byMem));
}

/** cgroup v2 `cpu.max` ("quota period" or "max period") → CPUs, or null when unlimited. */
export function cpuQuota(cpuMax: string | null): number | null {
  const [quota, period] = (cpuMax ?? "").trim().split(/\s+/);
  const q = Number(quota);
  const p = Number(period);
  return quota !== "max" && q > 0 && p > 0 ? q / p : null;
}

/** cgroup `memory.max` (v2) or `memory.limit_in_bytes` (v1) → bytes, or null when unlimited. */
export function memLimit(raw: string | null): number | null {
  const v = (raw ?? "").trim();
  if (!v || v === "max") return null;
  const n = Number(v);
  // v1 reports "unlimited" as a huge number near 2^63
  return Number.isFinite(n) && n > 0 && n < 2 ** 60 ? n : null;
}

/**
 * The CPUs and memory this process may really use. In a container (Railway) the OS reports the
 * HOST's cores and memory; the container's own limits are in its cgroup files.
 */
export function machine(read: (path: string) => string | null, hostCpus: number, hostMem: number): Machine {
  const quota = cpuQuota(read("/sys/fs/cgroup/cpu.max"));
  const mem = memLimit(read("/sys/fs/cgroup/memory.max")) ?? memLimit(read("/sys/fs/cgroup/memory/memory.limit_in_bytes"));
  return {
    cpus: quota ? Math.min(hostCpus, Math.max(1, Math.floor(quota))) : hostCpus,
    memBytes: mem ? Math.min(hostMem, mem) : hostMem,
  };
}

export const randomSecret = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");

/**
 * Postgres SCRAM-SHA-256 verifier for `password`, so ALTER ROLE never carries the plain
 * password (it could otherwise land in the server's statement log).
 */
export function scramVerifier(password: string, salt = crypto.getRandomValues(new Uint8Array(16)), iterations = 4096): string {
  const salted = pbkdf2Sync(password, salt, iterations, 32, "sha256");
  const clientKey = createHmac("sha256", salted).update("Client Key").digest();
  const storedKey = createHash("sha256").update(clientKey).digest();
  const serverKey = createHmac("sha256", salted).update("Server Key").digest();
  const b64 = (b: Uint8Array) => Buffer.from(b).toString("base64");
  return `SCRAM-SHA-256$${iterations}:${b64(salt)}$${b64(storedKey)}:${b64(serverKey)}`;
}

// Any fixed key, distinct from the migration lock in migrate.ts.
const LAUNCHER_LOCK = 7_301_190_002;

export type Prepared = { appPassword: string; cronSecret: string; ipHashSalt: string };

/** Secrets the launcher keeps in the database, so every restart and replica agrees on them. */
const SECRETS = { appPassword: "app_user_password", cronSecret: "cron_secret", ipHashSalt: "ip_hash_salt" } as const;

/**
 * Runs with the owner role before Next.js starts: migrate (under a lock), then make sure
 * app_user has a password and the generated secrets exist. They live in `_launcher`, an
 * owner-only table (app_user has no grant on it, and RLS-free tables are still invisible
 * without a grant).
 */
export async function prepareDatabase(ownerUrl: string, log = console.log): Promise<Prepared> {
  await migrate(ownerUrl, log);
  const sql = postgres(ownerUrl, { max: 1, ssl: sslFor(ownerUrl), onnotice: () => {} });
  try {
    // One transaction under a lock: replicas starting together would otherwise race on
    // CREATE TABLE and ALTER ROLE ("tuple concurrently updated").
    const out = await sql.begin(async (tx) => {
      await tx`select pg_advisory_xact_lock(${LAUNCHER_LOCK})`;
      await tx`create table if not exists _launcher (name text primary key, value text not null)`;
      await tx`revoke all on _launcher from public`;
      await tx`revoke all on _launcher from ${tx(APP_ROLE)}`;
      for (const name of Object.values(SECRETS)) {
        await tx`insert into _launcher (name, value) values (${name}, ${randomSecret()}) on conflict (name) do nothing`;
      }
      await tx`insert into _launcher (name, value) values ('purge_last_run', '-infinity') on conflict (name) do nothing`;
      const rows = await tx<{ name: string; value: string }[]>`select name, value from _launcher`;
      const get = (n: string) => rows.find((r) => r.name === n)!.value;
      const p: Prepared = {
        appPassword: get(SECRETS.appPassword),
        cronSecret: get(SECRETS.cronSecret),
        ipHashSalt: get(SECRETS.ipHashSalt),
      };
      // The verifier is base64 + '$:' only: no quote can appear in it.
      await tx.unsafe(`alter role ${APP_ROLE} with password '${scramVerifier(p.appPassword)}'`);
      return p;
    });
    log("app_user ready");
    return out;
  } finally {
    await sql.end();
  }
}

/**
 * Claims today's purge run: true for exactly one caller per ~day, across replicas.
 * `release` hands the claim back after a failed run so the next tick retries.
 */
export async function claimPurge(sql: postgres.Sql): Promise<boolean> {
  const rows = await sql`
    update _launcher set value = now()::text
    where name = 'purge_last_run' and value::timestamptz < now() - interval '23 hours'
    returning 1`;
  return rows.length === 1;
}

export async function releasePurge(sql: postgres.Sql): Promise<void> {
  await sql`update _launcher set value = '-infinity' where name = 'purge_last_run'`;
}

/**
 * Railway Buckets need CORS for the browser's presigned GET/PUT, and have no dashboard
 * setting for it, so the launcher sets it on every start. Never fatal: the app still
 * serves pages without it, only uploads fail (and the log says why).
 */
export async function applyStorageCors(cfg: StorageConfig | null, appOrigin: string | undefined, log = console.log) {
  if (cfg?.provider !== "railway") return;
  if (!appOrigin) {
    log("storage CORS skipped: APP_ORIGIN unknown (set it, or give the service a public domain)");
    return;
  }
  const s3 = new S3Client({
    region: cfg.region,
    endpoint: cfg.endpoint,
    forcePathStyle: cfg.pathStyle,
    credentials: { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey },
  });
  try {
    await s3.send(new PutBucketCorsCommand({ Bucket: cfg.bucket, CORSConfiguration: { CORSRules: corsRules(appOrigin) } }));
    log(`storage CORS set for ${new URL(appOrigin).origin}`);
  } catch (e) {
    log(`storage CORS failed (uploads will be blocked by the browser): ${(e as Error).name}: ${(e as Error).message}`);
  } finally {
    s3.destroy();
  }
}
