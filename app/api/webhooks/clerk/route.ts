import type { NextRequest } from "next/server";
import { verifyWebhook } from "@clerk/nextjs/webhooks";
import { ipHashFrom } from "@/lib/audit";
import { deleteAllUserData, USER_ID_RE } from "@/lib/data/account";
import { jsonError, jsonOk } from "@/lib/http";
import { allow } from "@/lib/ratelimit";

const MAX_BODY = 64 * 1024;

/**
 * Clerk → us (spec §7). The signature (CLERK_WEBHOOK_SIGNING_SECRET) is verified
 * before anything in the body is used; a bad signature is a 400 and changes nothing (§15 #11).
 */
export async function POST(req: NextRequest) {
  const ip = ipHashFrom(req.headers);
  if (!(await allow("webhook", ip ?? "no-ip"))) return jsonError(429, "rate_limited");
  if (Number(req.headers.get("content-length") ?? "0") > MAX_BODY) return jsonError(413, "too_large");

  let evt: Awaited<ReturnType<typeof verifyWebhook>>;
  try {
    evt = await verifyWebhook(req);
  } catch {
    return jsonError(400, "invalid_signature");
  }

  if (evt.type === "user.deleted") {
    const id = evt.data.id;
    if (!id || !USER_ID_RE.test(id)) return jsonError(400, "invalid_request");
    try {
      await deleteAllUserData(id, ip, "clerk_user_deleted");
    } catch {
      return jsonError(500, "server_error"); // Clerk retries; deletion is idempotent
    }
  }
  return jsonOk({ ok: true });
}
