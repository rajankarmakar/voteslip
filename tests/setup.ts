import { mock } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

// `server-only` throws outside a React Server Components bundle; tests run server code directly.
mock.module("server-only", () => ({}));

// `bun test` does not read .env.local. Load only the TEST_* database URLs from it
// (never the dev DATABASE_URL), without overriding variables already set (CI).
const envFile = join(import.meta.dir, "..", ".env.local");
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, "utf8").split("\n")) {
    const m = line.match(/^(TEST_DATABASE_URL(?:_MIGRATE)?)=(\S+)/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
}
