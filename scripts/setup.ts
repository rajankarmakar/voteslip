// One-command local stack: `bun run setup`
// 1. starts Postgres (5434), S3 storage (9100) and the Upstash REST proxy (8079) from compose.yaml
// 2. runs migrations on the dev and test databases (owner role)
// 3. gives app_user a random password
// 4. creates the dev + test buckets with CORS for the app origin
// 5. writes all local URLs/keys into .env.local (keeps an existing IP_HASH_SALT)
// Safe to re-run. Secrets are written to .env.local only, never printed.
import { $ } from "bun";
import { CreateBucketCommand, ListBucketsCommand, PutBucketCorsCommand, S3Client } from "@aws-sdk/client-s3";
import postgres from "postgres";
import { join } from "node:path";
import { migrate } from "./migrate";

const root = join(import.meta.dir, "..");
const HOST = "127.0.0.1:5434";
const OWNER = "voteslip_owner:local_dev_only_owner";
const ownerUrl = (db: string) => `postgres://${OWNER}@${HOST}/${db}`;

console.log("• starting Postgres, storage, redis (docker compose)…");
await $`docker compose up -d --wait db storage redis redis-http`.cwd(root).quiet();

for (const db of ["voteslip", "voteslip_test"]) {
  await migrate(ownerUrl(db), (m) => console.log(`• ${db}: ${m}`));
}

const password = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");
const sql = postgres(ownerUrl("voteslip"), { max: 1, onnotice: () => {} });
await sql.unsafe(`alter role app_user with password '${password}'`); // base64url: no quotes possible
await sql.end();
const appUrl = (db: string) => `postgres://app_user:${password}@${HOST}/${db}`;

// ---- storage (S3-compatible stand-in for R2)
const S3 = { endpoint: "http://127.0.0.1:9100", key: "local_dev_access_key", secret: "local_dev_only_secret_key" };
const s3 = new S3Client({
  region: "auto",
  endpoint: S3.endpoint,
  forcePathStyle: true,
  credentials: { accessKeyId: S3.key, secretAccessKey: S3.secret },
});
for (let i = 0; ; i++) {
  try {
    await s3.send(new ListBucketsCommand({}));
    break;
  } catch (e) {
    if (i > 30) throw e;
    await Bun.sleep(1000); // storage still starting
  }
}
for (const bucket of ["voteslip", "voteslip-test"]) {
  try {
    await s3.send(new CreateBucketCommand({ Bucket: bucket }));
  } catch (e) {
    const name = (e as Error).name;
    if (name !== "BucketAlreadyOwnedByYou" && name !== "BucketAlreadyExists") throw e;
  }
  // Same CORS rule we apply to R2 in production (README / spec §14.1), for the dev origin.
  await s3.send(
    new PutBucketCorsCommand({
      Bucket: bucket,
      CORSConfiguration: {
        CORSRules: [
          {
            AllowedOrigins: ["http://localhost:3000"],
            AllowedMethods: ["GET", "PUT"],
            AllowedHeaders: ["content-type"],
            ExposeHeaders: ["ETag"],
            MaxAgeSeconds: 600,
          },
        ],
      },
    }),
  );
  console.log(`• bucket ${bucket} ready`);
}

const envPath = join(root, ".env.local");
const file = Bun.file(envPath);
let text = (await file.exists()) ? await file.text() : await Bun.file(join(root, ".env.example")).text();
const existing = (k: string) => text.match(new RegExp(`^${k}=(\\S+)`, "m"))?.[1];
const randomSecret = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");

const values: Record<string, string> = {
  R2_ENDPOINT: S3.endpoint,
  R2_ACCESS_KEY_ID: S3.key,
  R2_SECRET_ACCESS_KEY: S3.secret,
  R2_BUCKET: "voteslip",
  TEST_R2_BUCKET: "voteslip-test",
  UPSTASH_REDIS_REST_URL: "http://127.0.0.1:8079",
  UPSTASH_REDIS_REST_TOKEN: "local_dev_only_upstash_token",
  IP_HASH_SALT: existing("IP_HASH_SALT") ?? randomSecret(),
  APP_ORIGIN: existing("APP_ORIGIN") ?? "http://localhost:3000",
  DATABASE_URL: appUrl("voteslip"),
  DATABASE_URL_MIGRATE: ownerUrl("voteslip"),
  TEST_DATABASE_URL: appUrl("voteslip_test"),
  TEST_DATABASE_URL_MIGRATE: ownerUrl("voteslip_test"),
};

for (const [k, v] of Object.entries(values)) {
  const line = `${k}=${v}`;
  const re = new RegExp(`^${k}=.*$`, "m");
  text = re.test(text) ? text.replace(re, line) : `${text.trimEnd()}\n${line}\n`;
}
await Bun.write(envPath, text);
console.log("• wrote local URLs and keys to .env.local");
console.log("✓ local stack ready: postgres :5434, storage :9100, rate-limit :8079");
