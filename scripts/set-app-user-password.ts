// Generates a strong password for the app_user role and prints the
// DATABASE_URL to paste into .env.local / Vercel. Run it yourself:
//   bun run db:app-user
// The password is shown once and never written to disk by this script.
import postgres from "postgres";

const url = process.env.DATABASE_URL_MIGRATE;
if (!url) {
  console.error("Set DATABASE_URL_MIGRATE (owner role) in .env.local");
  process.exit(1);
}

const bytes = crypto.getRandomValues(new Uint8Array(32));
const password = Buffer.from(bytes).toString("base64url"); // 43 chars, URL-safe

const local = ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);
const sql = postgres(url, { max: 1, ssl: local ? false : "require" });
await sql.unsafe(`alter role app_user with password '${password}'`); // password is base64url: no quotes possible
await sql.end();

const u = new URL(url);
u.username = "app_user";
u.password = password;
// Neon: use the pooled host (the one containing "-pooler").
if (u.hostname.includes(".neon.tech") && !u.hostname.includes("-pooler")) {
  const [first, ...rest] = u.hostname.split(".");
  u.hostname = [`${first}-pooler`, ...rest].join(".");
}
console.log("\nPut this in .env.local (and Vercel) as DATABASE_URL:\n");
console.log(u.toString());
console.log();
