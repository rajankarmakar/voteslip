// The app's two languages (Settings → ভাষা, user_settings.ui_lang). English always uses
// 0–9; Bangla uses the user's saved digit style (default ১২৩).
import { fmtNumber } from "@/lib/text";
import { bn, type Dict } from "./bn";
import { en } from "./en";

export type Lang = "bn" | "en";
export type Digits = "bn" | "en";
export type { Dict };

export const digitsFor = (lang: Lang, saved: Digits): Digits => (lang === "en" ? "en" : saved);

export function makeT(lang: Lang, digits: Digits): Dict {
  const n = (v: number) => fmtNumber(v, digits);
  return lang === "en" ? en(n) : bn(n);
}

/** Dates as the app shows them: day, short month (and time), Dhaka time. */
export const locale = (digits: Digits) => (digits === "bn" ? "bn-BD" : "en-GB");

/** The login screen's language for visitors who are not signed in (read by lib/i18n/server). */
export const LANG_COOKIE = "vs-lang";
