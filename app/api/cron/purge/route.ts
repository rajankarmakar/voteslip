import { timingSafeEqual } from "node:crypto";
import { jsonError, jsonOk } from "@/lib/http";
import { runPlanDaily } from "@/lib/data/plan-daily";
import { purgeExpired } from "@/lib/purge";

/** Vercel Cron sends `Authorization: Bearer $CRON_SECRET`. No secret configured → always 401. */
function authorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 16) return false;
  const got = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  return got.length === want.length && timingSafeEqual(got, want);
}

/** The daily run: retention purge, then the plan reminders and expiries. One failing doesn't stop the other. */
export async function GET(req: Request) {
  if (!authorized(req)) return jsonError(401, "unauthorized");
  const [purge, plans] = await Promise.allSettled([purgeExpired(), runPlanDaily()]);
  if (purge.status === "rejected" || plans.status === "rejected") return jsonError(500, "server_error");
  return jsonOk({ ...purge.value, ...plans.value });
}
