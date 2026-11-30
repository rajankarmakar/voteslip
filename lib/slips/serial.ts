// Slip serial numbers follow user_settings.serial_mode (spec §11).
import { fmtDigits } from "@/lib/text";

export type SerialMode = "list_order" | "restart_1" | "custom_start";

/**
 * Serial for the `index`-th slip (0-based) of an export.
 * list_order keeps the voter list's own serial; restart_1 counts from 1; custom_start from `start`.
 */
export function slipSerial(mode: SerialMode, start: number, index: number, listSerial: number): number {
  if (mode === "list_order") return listSerial;
  if (mode === "restart_1") return index + 1;
  return start + index;
}

/** 7 → "০০৭" (bn) / "007" (en); at least 3 digits. */
export function fmtSerial(n: number, digits: "bn" | "en"): string {
  return fmtDigits(String(n).padStart(3, "0"), digits);
}

/** "2027-01-15" → "১৫/০১/২০২৭" */
export function fmtDate(iso: string | null, digits: "bn" | "en"): string | null {
  const m = iso?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? fmtDigits(`${m[3]}/${m[2]}/${m[1]}`, digits) : null;
}

const DHAKA_DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka", year: "numeric", month: "2-digit", day: "2-digit" });

/** A timestamp as a Bangladesh calendar date, e.g. "১২/০১/২০২৭" (UTC would be a day off before 06:00). */
export function fmtDhakaDate(d: Date, digits: "bn" | "en"): string {
  return fmtDate(DHAKA_DAY.format(d), digits)!;
}
