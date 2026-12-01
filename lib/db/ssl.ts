// Shared by the app's db client and the scripts (migrate, launcher), so no "server-only" here.

const LOCAL_HOSTS = ["localhost", "127.0.0.1", "[::1]"];

/**
 * SSL per host: off for local Docker and Railway's private network (*.railway.internal is
 * already encrypted by Railway, and its Postgres does not offer TLS there), required otherwise.
 * DATABASE_SSL=disable|require overrides.
 */
export function sslFor(url: string, env: Record<string, string | undefined> = process.env): false | "require" {
  if (env.DATABASE_SSL === "disable") return false;
  if (env.DATABASE_SSL === "require") return "require";
  const host = new URL(url).hostname;
  return LOCAL_HOSTS.includes(host) || host.endsWith(".railway.internal") ? false : "require";
}
