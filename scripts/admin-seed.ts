// Sets THE super admin (migration 0021: exactly one row in super_admin, owner-only). The only
// way an admin is ever made: never through the app. The account is found in Clerk by its
// verified email, so the person must have signed in once first (Google sign-in; no password).
//
//   bun run admin:seed                       uses SUPER_ADMIN_EMAIL from .env.local
//   bun run admin:seed --email a@b.example   or names the email
//
// Needs DATABASE_URL_MIGRATE (the owner role) and CLERK_SECRET_KEY. On Railway the launcher
// runs the same seed at boot when SUPER_ADMIN_EMAIL is set (scripts/start.ts). Seeding another
// email replaces the admin. No email is ever written to the repo: it comes from env or the CLI.
import postgres from "postgres";
import { sslFor } from "../lib/db/ssl";

type ClerkEmail = { email_address: string; verification: { status: string } | null };
type ClerkUser = { id: string; email_addresses: ClerkEmail[] };

export class SeedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SeedError";
  }
}

/** A plausible email, trimmed and lower-cased. */
export function normalizeEmail(raw: string | undefined): string {
  const email = (raw ?? "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) throw new SeedError("give a valid email (--email or SUPER_ADMIN_EMAIL)");
  return email;
}

/** The Clerk user id that owns `email` as a VERIFIED address. */
export async function findClerkUserId(email: string, secretKey: string, fetchImpl: typeof fetch = fetch): Promise<string> {
  const url = new URL("https://api.clerk.com/v1/users");
  url.searchParams.append("email_address", email);
  const res = await fetchImpl(url, { headers: { Authorization: `Bearer ${secretKey}` } });
  if (!res.ok) throw new SeedError(`Clerk answered ${res.status}: check CLERK_SECRET_KEY`);
  const users = (await res.json()) as ClerkUser[];
  const owners = users.filter((u) =>
    u.email_addresses.some((e) => e.email_address.toLowerCase() === email && e.verification?.status === "verified"),
  );
  if (owners.length === 0) throw new SeedError("no Clerk account has this email verified: sign in to the app once with it first");
  if (owners.length > 1) throw new SeedError("more than one Clerk account has this email");
  return owners[0].id;
}

/** Make `userId` the one super admin. Returns whether it changed, and whether someone else was replaced. */
export async function setSuperAdmin(sql: postgres.Sql, userId: string): Promise<{ changed: boolean; replaced: boolean }> {
  return sql.begin(async (tx) => {
    const [old] = await tx<{ user_id: string }[]>`select user_id from super_admin for update`;
    if (old?.user_id === userId) return { changed: false, replaced: false };
    await tx`
      insert into super_admin (singleton, user_id) values (true, ${userId})
      on conflict (singleton) do update set user_id = excluded.user_id, set_at = now()`;
    return { changed: true, replaced: Boolean(old) };
  });
}

/** Find the account and set it, logging only the outcome (never the email or the id). */
export async function seedSuperAdmin(
  opts: { ownerUrl: string; email: string; secretKey: string; fetchImpl?: typeof fetch },
  log: (m: string) => void = console.log,
): Promise<void> {
  const email = normalizeEmail(opts.email);
  const userId = await findClerkUserId(email, opts.secretKey, opts.fetchImpl);
  const sql = postgres(opts.ownerUrl, { max: 1, ssl: sslFor(opts.ownerUrl), onnotice: () => {} });
  try {
    const r = await setSuperAdmin(sql, userId);
    log(!r.changed ? "super admin: unchanged" : r.replaced ? "super admin: replaced" : "super admin: set");
  } finally {
    await sql.end();
  }
}

if (import.meta.main) {
  const i = process.argv.indexOf("--email");
  const email = i > 0 ? process.argv[i + 1] : process.env.SUPER_ADMIN_EMAIL;
  const ownerUrl = process.env.DATABASE_URL_MIGRATE;
  const secretKey = process.env.CLERK_SECRET_KEY;
  try {
    if (!ownerUrl) throw new SeedError("set DATABASE_URL_MIGRATE (the owner role)");
    if (!secretKey) throw new SeedError("set CLERK_SECRET_KEY");
    await seedSuperAdmin({ ownerUrl, email: email ?? "", secretKey });
  } catch (e) {
    console.error(e instanceof SeedError ? `admin-seed: ${e.message}` : e);
    process.exit(1);
  }
}
