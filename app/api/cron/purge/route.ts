import { timingSafeEqual } from "node:crypto";
import { jsonError, jsonOk } from "@/lib/http";
import { purgeExpired } from "@/lib/purge";

/** Vercel Cron sends `Authorization: Bearer $CRON_SECRET`. No secret configured → always 401. */
function authorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 16) return false;
  const got = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  return got.length === want.length && timingSafeEqual(got, want);
}

export async function GET(req: Request) {
  if (!authorized(req)) return jsonError(401, "unauthorized");
  try {
    return jsonOk(await purgeExpired());
  } catch {
    return jsonError(500, "server_error");
  }
}
