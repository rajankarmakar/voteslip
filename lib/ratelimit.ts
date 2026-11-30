import "server-only";
import { Redis } from "@upstash/redis";

// Spec §7 "Abuse protection". Uses the Upstash REST API (locally served by the
// redis-http container in compose.yaml). Only INCR/EXPIRE/GET are used, so it
// runs the same on Upstash and on plain Redis.
//
// Algorithm: sliding-window approximation over two fixed windows:
//   estimate = current + previous * (1 - elapsed_fraction_of_current_window)

export const LIMITS = {
  uploadInit: { tokens: 20, windowSec: 3600 },
  ocrSave: { tokens: 120, windowSec: 3600 },
  export: { tokens: 30, windowSec: 3600 },
  settings: { tokens: 60, windowSec: 3600 },
  candidates: { tokens: 120, windowSec: 3600 },
  formats: { tokens: 120, windowSec: 3600 },
  designs: { tokens: 120, windowSec: 3600 },
  company: { tokens: 60, windowSec: 3600 },
  bulkDelete: { tokens: 60, windowSec: 3600 },
  reviewEdit: { tokens: 1200, windowSec: 3600 },
  webhook: { tokens: 60, windowSec: 60 },
} as const;

export type LimitName = keyof typeof LIMITS;

let redis: Redis | null = null;
function client(): Redis {
  if (redis) return redis;
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) throw new Error("Upstash is not configured"); // fail closed
  redis = new Redis({ url, token, automaticDeserialization: false });
  return redis;
}

async function hit(name: LimitName, id: string, now = Date.now()): Promise<boolean> {
  const { tokens, windowSec } = LIMITS[name];
  const windowMs = windowSec * 1000;
  const slot = Math.floor(now / windowMs);
  const cur = `rl:${name}:${id}:${slot}`;
  const prev = `rl:${name}:${id}:${slot - 1}`;
  const [count, , previous] = await client()
    .pipeline()
    .incr(cur)
    .expire(cur, windowSec * 2)
    .get<string>(prev)
    .exec<[number, number, string | null]>();
  const elapsed = (now % windowMs) / windowMs;
  const estimate = count + Number(previous ?? 0) * (1 - elapsed);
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
