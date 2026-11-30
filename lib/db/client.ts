import "server-only";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import * as schema from "./schema";

// RAW CLIENT. Only lib/db/tenant.ts may import this (ESLint enforces it).
// Connects as app_user (NOBYPASSRLS) via Neon's pooled endpoint.

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");

const globalForDb = globalThis as unknown as { pg?: postgres.Sql };

const pg =
  globalForDb.pg ??
  postgres(url, {
    max: 5,
    prepare: false, // required by PgBouncer transaction pooling (Neon pooler)
    idle_timeout: 20,
    connect_timeout: 10,
    ssl: ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname) ? false : "require",
  });
if (process.env.NODE_ENV !== "production") globalForDb.pg = pg;

export const db = drizzle(pg, { schema });
export type Db = typeof db;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
