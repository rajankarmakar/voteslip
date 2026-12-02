import { describe, expect, test } from "bun:test";
import { sslFor } from "@/lib/db/ssl";
import { appOrigin, appUrlFrom, childEnv, isOwnerUrl, scramVerifier, workerCount } from "../../scripts/launcher";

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
  test("slip workers: one per CPU minus one for Next.js, 1..8; SLIP_WORKERS overrides", () => {
    expect(workerCount({}, 1)).toBe(1);
    expect(workerCount({}, 2)).toBe(1);
    expect(workerCount({}, 4)).toBe(3);
    expect(workerCount({}, 32)).toBe(8);
    expect(workerCount({ SLIP_WORKERS: "0" }, 8)).toBe(0);
    expect(workerCount({ SLIP_WORKERS: "12" }, 2)).toBe(12);
    expect(workerCount({ SLIP_WORKERS: "lots" }, 4)).toBe(3);
  });
});
