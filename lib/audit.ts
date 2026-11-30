import "server-only";
import { createHmac } from "node:crypto";
import { headers } from "next/headers";
import { auditLog } from "@/lib/db/schema";
import type { Tx } from "@/lib/db/tenant";

/** Salted hash of the client IP; the raw IP is never stored (spec §7). */
export async function ipHash(): Promise<string | null> {
  return ipHashFrom(await headers());
}

/** Same, from explicit request headers (route handlers that get a Request). */
export function ipHashFrom(h: Headers): string | null {
  const salt = process.env.IP_HASH_SALT;
  if (!salt) return null;
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "";
  if (!ip) return null;
  return createHmac("sha256", salt).update(ip).digest("hex").slice(0, 32);
}

/** Append one audit row inside the caller's withUser transaction. Never log voter data. */
export async function audit(
  tx: Tx,
  ownerId: string,
  action: string,
  entity?: string,
  entityId?: string,
  ip?: string | null,
) {
  await tx.insert(auditLog).values({ ownerId, action, entity, entityId, ipHash: ip ?? null });
}
