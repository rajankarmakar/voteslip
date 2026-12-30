import "server-only";
import { Redis } from "@upstash/redis";
import { sql } from "drizzle-orm";
import { withNoTenant } from "@/lib/db/tenant";

// Spec §7 "Abuse protection". Two interchangeable stores:
//  - Upstash REST API when UPSTASH_REDIS_REST_URL + _TOKEN are set (locally: the redis-http
//    container in compose.yaml). Only INCR/EXPIRE/GET are used, so plain Redis works too.
//  - Otherwise Postgres (migration 0010, rate_limit_hit()), so a deploy with only a database
//    (Railway) still enforces every limit. Never "no limit": a store error blocks the request.
//
// Algorithm: sliding-window approximation over two fixed windows:
//   estimate = current + previous * (1 - elapsed_fraction_of_current_window)

export const LIMITS = {
  uploadInit: { tokens: 20, windowSec: 3600 },
  // One save per scanned page, and only while the user's own list is being scanned (uploads above cap the
  // lists). A big list is 150+ pages, so this has room for a busy hour of full-size lists.
  ocrSave: { tokens: 4000, windowSec: 3600 },
  settings: { tokens: 60, windowSec: 3600 },
  // The home form saves text sizes as they change (once per pause), so it has more room.
  textStyle: { tokens: 600, windowSec: 3600 },
  // Asking for a list's slip PDFs (each new job is real work for the workers).
  slips: { tokens: 60, windowSec: 3600 },
  bulkDelete: { tokens: 60, windowSec: 3600 },
  webhook: { tokens: 60, windowSec: 60 },
  // Public QR page (/p/<code>), per IP: a slip holder opens it a few times; guessing codes is slow.
  posterView: { tokens: 60, windowSec: 60 },
} as const;

export type LimitName = keyof typeof LIMITS;

type Counts = [current: number, previous: number];

let redis: Redis | null = null;
function upstash(): Redis | null {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  redis ??= new Redis({ url, token, automaticDeserialization: false });
  return redis;
}

async function redisCounts(r: Redis, name: LimitName, id: string, slot: number, windowSec: number): Promise<Counts> {
  const cur = `rl:${name}:${id}:${slot}`;
  const prev = `rl:${name}:${id}:${slot - 1}`;
  const [count, , previous] = await r
    .pipeline()
    .incr(cur)
    .expire(cur, windowSec * 2)
    .get<string>(prev)
    .exec<[number, number, string | null]>();
  return [count, Number(previous ?? 0)];
}

async function postgresCounts(name: LimitName, id: string, slot: number, windowSec: number): Promise<Counts> {
  // No tenant needed: app_user may only call the SECURITY DEFINER function (migration 0010).
  const rows = (await withNoTenant((tx) =>
    tx.execute(sql`select current_count, previous_count from rate_limit_hit(${name}, ${id}, ${slot}, ${windowSec})`),
  )) as unknown as { current_count: number; previous_count: number }[];
  return [rows[0].current_count, rows[0].previous_count];
}

async function hit(name: LimitName, id: string, now = Date.now()): Promise<boolean> {
  const { tokens, windowSec } = LIMITS[name];
  const windowMs = windowSec * 1000;
  const slot = Math.floor(now / windowMs);
  const r = upstash();
  const [count, previous] = r ? await redisCounts(r, name, id, slot, windowSec) : await postgresCounts(name, id, slot, windowSec);
  const elapsed = (now % windowMs) / windowMs;
  const estimate = count + previous * (1 - elapsed);
  return estimate <= tokens;
}

/**
 * Returns true when the request may proceed. Checks every identifier given
 * (user id and salted IP hash); any one over the limit blocks the request.
 */
export async function allow(name: LimitName, ...ids: (string | null | undefined)[]): Promise<boolean> {
  const keys = ids.filter((x): x is string => !!x);
  if (keys.length === 0) return false;
  const results = await Promise.all(keys.map((k) => hit(name, k)));
  return results.every(Boolean);
}
