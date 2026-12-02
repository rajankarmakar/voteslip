import { describe, expect, test } from "bun:test";
import { sslFor } from "@/lib/db/ssl";
import { appOrigin, appUrlFrom, childEnv, cpuQuota, isOwnerUrl, machine, memLimit, scramVerifier, workerCount } from "../../scripts/launcher";

const OWNER = "postgresql://postgres:s3cr%40t@postgres.railway.internal:5432/railway";

describe("launcher", () => {
  test("owner url vs app_user url", () => {
    expect(isOwnerUrl(OWNER)).toBe(true);
    expect(isOwnerUrl("postgres://app_user:x@127.0.0.1:5434/voteslip")).toBe(false);
  });

  test("app url keeps host and database, swaps the login", () => {
    const u = new URL(appUrlFrom(OWNER, "pw_-AZ09"));
    expect(u.username).toBe("app_user");
    expect(u.password).toBe("pw_-AZ09");
    expect(u.host).toBe("postgres.railway.internal:5432");
    expect(u.pathname).toBe("/railway");
  });

  test("Next.js never receives owner credentials", () => {
    const env = childEnv(
      { DATABASE_URL: OWNER, DATABASE_URL_MIGRATE: OWNER, DATABASE_PUBLIC_URL: OWNER, PGPASSWORD: "x", PGUSER: "postgres", PORT: "8080" },
      { DATABASE_URL: "postgres://app_user:p@h/db", APP_ORIGIN: undefined },
    );
    expect(env).toEqual({ DATABASE_URL: "postgres://app_user:p@h/db", PORT: "8080" });
    expect(JSON.stringify(env)).not.toContain("s3cr");
  });

  test("APP_ORIGIN: explicit wins, else Railway public domain", () => {
    expect(appOrigin({ APP_ORIGIN: "https://a.example", RAILWAY_PUBLIC_DOMAIN: "b.up.railway.app" })).toBe("https://a.example");
    expect(appOrigin({ RAILWAY_PUBLIC_DOMAIN: "b.up.railway.app" })).toBe("https://b.up.railway.app");
    expect(appOrigin({})).toBeUndefined();
  });

  test("SCRAM verifier has Postgres' format and no quotes", () => {
    const v = scramVerifier("password");
    expect(v).toMatch(/^SCRAM-SHA-256\$4096:[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$/);
  });
});

describe("sslFor", () => {
  test("off for local and Railway private network, required elsewhere", () => {
    expect(sslFor("postgres://u@127.0.0.1:5434/d", {})).toBe(false);
    expect(sslFor(OWNER, {})).toBe(false);
    expect(sslFor("postgres://u@shuttle.proxy.rlwy.net:123/d", {})).toBe("require");
  });
  test("DATABASE_SSL overrides", () => {
    expect(sslFor(OWNER, { DATABASE_SSL: "require" })).toBe("require");
    expect(sslFor("postgres://u@db.example.com/d", { DATABASE_SSL: "disable" })).toBe(false);
  });
  const GB = 1024 ** 3;
  test("slip workers: CPUs − 1, what fits in memory, at most 8, at least 1; SLIP_WORKERS overrides", () => {
    const big = 64 * GB;
    expect(workerCount({}, { cpus: 1, memBytes: big })).toBe(1);
    expect(workerCount({}, { cpus: 4, memBytes: big })).toBe(3);
    expect(workerCount({}, { cpus: 32, memBytes: big })).toBe(8);
    // memory: 512 MB kept for Next.js, 400 MB per worker
    expect(workerCount({}, { cpus: 32, memBytes: 1 * GB })).toBe(1);
    expect(workerCount({}, { cpus: 32, memBytes: 2 * GB })).toBe(3);
    expect(workerCount({}, { cpus: 32, memBytes: 4 * GB })).toBe(8);
    expect(workerCount({}, { cpus: 8, memBytes: 0.5 * GB })).toBe(1); // tiny box: still makes slips
    expect(workerCount({ SLIP_WORKERS: "0" }, { cpus: 8, memBytes: big })).toBe(0);
    expect(workerCount({ SLIP_WORKERS: "12" }, { cpus: 2, memBytes: GB })).toBe(12);
    expect(workerCount({ SLIP_WORKERS: "lots" }, { cpus: 4, memBytes: big })).toBe(3);
  });

  test("container limits come from cgroup files, not the host's numbers", () => {
    expect(cpuQuota("200000 100000\n")).toBe(2);
    expect(cpuQuota("max 100000")).toBeNull();
    expect(cpuQuota(null)).toBeNull();
    expect(memLimit("2147483648\n")).toBe(2 * GB);
    expect(memLimit("max")).toBeNull();
    expect(memLimit("9223372036854771712")).toBeNull(); // cgroup v1 "unlimited"
    expect(memLimit(null)).toBeNull();

    // Railway-like: host has 32 cores and 128 GB, the container 2 vCPU and 2 GB → 1 worker
    const files: Record<string, string> = { "/sys/fs/cgroup/cpu.max": "200000 100000", "/sys/fs/cgroup/memory.max": String(2 * GB) };
    const box = machine((p) => files[p] ?? null, 32, 128 * GB);
    expect(box).toEqual({ cpus: 2, memBytes: 2 * GB });
    expect(workerCount({}, box)).toBe(1);
    // cgroup v1 memory file; no CPU quota
    const v1 = machine((p) => (p === "/sys/fs/cgroup/memory/memory.limit_in_bytes" ? String(4 * GB) : null), 8, 16 * GB);
    expect(v1).toEqual({ cpus: 8, memBytes: 4 * GB });
    // no cgroup files at all (a laptop): the OS numbers
    expect(machine(() => null, 8, 8 * GB)).toEqual({ cpus: 8, memBytes: 8 * GB });
  });
});
