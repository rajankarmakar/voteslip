import "server-only";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import * as schema from "./schema";
import { sslFor } from "./ssl";

// RAW CLIENT. Only lib/db/tenant.ts may import this (ESLint enforces it).
// Connects as app_user (NOBYPASSRLS).

const globalForDb = globalThis as unknown as { pg?: postgres.Sql };

function connect() {
  // Read lazily so `next build` can import this module without a database.
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const pg =
    globalForDb.pg ??
    postgres(url, {
      max: 5,
      prepare: false, // safe behind PgBouncer-style poolers too
      idle_timeout: 20,
      connect_timeout: 10,
      ssl: sslFor(url),
    });
  if (process.env.NODE_ENV !== "production") globalForDb.pg = pg;
  return drizzle(pg, { schema });
}

let instance: ReturnType<typeof connect> | undefined;

export const db = new Proxy({} as ReturnType<typeof connect>, {
  get(_t, prop) {
    instance ??= connect();
    const v = Reflect.get(instance, prop, instance);
    return typeof v === "function" ? v.bind(instance) : v;
  },
});
export type Db = ReturnType<typeof connect>;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
