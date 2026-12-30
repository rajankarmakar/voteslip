import { z } from "zod";
import { cleanText, toAsciiDigits } from "@/lib/text";
import { DEFAULT_SLIP_TEXT, slipTextShape } from "@/lib/validation/slip";

export const DIGITS = ["bn", "en"] as const;
export const OCR_LANGS = ["ben", "ben+eng"] as const;

/** Settings form input. `.strict()` rejects unknown fields (spec §7). */
export const settingsSchema = z
  .object({
    digits: z.enum(DIGITS),
    ocrLang: z.enum(OCR_LANGS),
    retentionDays: z.coerce.number().int().min(1).max(365),
    // Slip defaults a new list starts with (migration 0013).
    ...slipTextShape,
  })
  .strict();

export type SettingsInput = z.infer<typeof settingsSchema>;

export const DEFAULT_SETTINGS: SettingsInput = {
  digits: "bn",
  ocrLang: "ben",
  retentionDays: 90,
  ...DEFAULT_SLIP_TEXT,
  textStyle: {},
};

/** Typed confirmation the user must enter before "delete all my data", in the app's language. */
export const DELETE_ALL_CONFIRM = { bn: "সব মুছুন", en: "delete all" } as const;

/** Either language's word confirms (case and spacing ignored for English). */
export const confirmsDeleteAll = (typed: string) => {
  const s = typed.normalize("NFC").trim();
  return s === DELETE_ALL_CONFIRM.bn || s.toLowerCase().replace(/\s+/g, " ") === DELETE_ALL_CONFIRM.en;
};

export const UI_LANGS = ["bn", "en"] as const;
export type UiLang = (typeof UI_LANGS)[number];

const optionalText = (max: number) =>
  z
    .string()
    .optional()
    .transform((s) => cleanText(s ?? ""))
    .pipe(z.string().max(max))
    .transform((s) => s || null);

/**
 * The Settings page's profile card (migration 0017). Empty fields are saved as "none". A phone
 * number may be typed with Bangla digits, spaces or dashes; it is stored as plain digits.
 */
export const profileSchema = z
  .object({
    fullName: optionalText(100),
    phone: z
      .string()
      .optional()
      .transform((s) => toAsciiDigits(s ?? "").replace(/[\s\-().]/g, ""))
      .pipe(z.union([z.literal(""), z.string().regex(/^\+?[0-9]{6,15}$/)]))
      .transform((s) => s || null),
    address: optionalText(300),
  })
  .strict();

export type ProfileInput = z.infer<typeof profileSchema>;
export type Profile = ProfileInput & { uiLang: UiLang };
