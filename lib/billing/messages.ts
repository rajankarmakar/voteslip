// The message a slip button shows when making a PDF failed, including the plan's blocked
// reasons (lib/data/slips SlipBlocked). Plain: used by client components.
import type { Dict } from "@/lib/i18n/bn";

export type SlipFail = { ok: false; error: string; limit?: number; resetsAt?: string | null; note?: string | null };

/** "1 January" in Bangladesh time, in the user's digits. */
const day = (iso: string, digits: "bn" | "en") =>
  new Intl.DateTimeFormat(digits === "bn" ? "bn-BD" : "en-GB", { day: "numeric", month: "long", timeZone: "Asia/Dhaka" }).format(new Date(iso));

export function slipFailMessage(r: SlipFail | null | undefined, t: Dict, digits: "bn" | "en", fallback = t.common.makeFailed): string {
  if (!r) return t.common.serverError;
  const resets = r.resetsAt ? day(r.resetsAt, digits) : "";
  switch (r.error) {
    case "rate_limited":
      return t.common.rateLimited;
    case "invalid_request":
      return t.common.invalid;
    case "suspended":
      return r.note ? `${t.blocked.suspended} ${t.blocked.because(r.note)}` : t.blocked.suspended;
    case "free_limit":
      return t.blocked.freeLimit(r.limit ?? 0, resets);
    case "expired":
      return t.blocked.expired(r.limit ?? 0, resets);
    default:
      return fallback;
  }
}
