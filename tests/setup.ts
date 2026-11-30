import { mock } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

// `server-only` throws outside a React Server Components bundle; tests run server code directly.
mock.module("server-only", () => ({}));

// `bun test` does not read .env.local. Load only test/local-service values from it
// (never the dev DATABASE_URL), without overriding variables already set (CI).
const envFile = join(import.meta.dir, "..", ".env.local");
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, "utf8").split("\n")) {
    const m = line.match(
      /^(TEST_DATABASE_URL(?:_MIGRATE)?|TEST_R2_BUCKET|R2_ENDPOINT|R2_ACCESS_KEY_ID|R2_SECRET_ACCESS_KEY|UPSTASH_REDIS_REST_URL|UPSTASH_REDIS_REST_TOKEN|SAMPLE_VOTER_PDF)=(.+)/,
    );
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
}

// Per-IP rate limits need the salt; without it every request shares one "no-ip" bucket.
process.env.IP_HASH_SALT ??= "test-only-ip-hash-salt";

// Server code under test (lib/db/client.ts) reads DATABASE_URL: point it at the TEST database only.
if (process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
else delete process.env.DATABASE_URL;

// Storage under test uses the TEST bucket only.
if (process.env.TEST_R2_BUCKET) process.env.R2_BUCKET = process.env.TEST_R2_BUCKET;
else delete process.env.R2_BUCKET;
