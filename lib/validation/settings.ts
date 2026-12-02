import { z } from "zod";

export const DIGITS = ["bn", "en"] as const;
export const OCR_LANGS = ["ben", "ben+eng"] as const;

/** Settings form input. `.strict()` rejects unknown fields (spec §7). */
export const settingsSchema = z
  .object({
    digits: z.enum(DIGITS),
    ocrLang: z.enum(OCR_LANGS),
    retentionDays: z.coerce.number().int().min(1).max(365),
  })
  .strict();

export type SettingsInput = z.infer<typeof settingsSchema>;

export const DEFAULT_SETTINGS: SettingsInput = {
  digits: "bn",
  ocrLang: "ben",
  retentionDays: 90,
};

/** Typed confirmation the user must enter before "delete all my data". */
export const DELETE_ALL_CONFIRM = "সব মুছুন";
