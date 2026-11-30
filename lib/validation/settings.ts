import { z } from "zod";

export const SERIAL_MODES = ["list_order", "restart_1", "custom_start"] as const;
export const DIGITS = ["bn", "en"] as const;
export const PAPERS = ["A4", "A3"] as const;
// Design offers 4 and 6 per page; other layouts arrive with the slip-design PR.
export const LAYOUTS = ["four_per_page", "six_per_page"] as const;
export const OCR_LANGS = ["ben", "ben+eng"] as const;

/** Settings form input. `.strict()` rejects unknown fields (spec §7). */
export const settingsSchema = z
  .object({
    serialMode: z.enum(SERIAL_MODES),
    serialStart: z.coerce.number().int().min(1).max(999999),
    digits: z.enum(DIGITS),
    paper: z.enum(PAPERS),
    defaultLayout: z.enum(LAYOUTS),
    ocrLang: z.enum(OCR_LANGS),
    retentionDays: z.coerce.number().int().min(1).max(365),
  })
  .strict();

export type SettingsInput = z.infer<typeof settingsSchema>;

export const DEFAULT_SETTINGS: SettingsInput = {
  serialMode: "list_order",
  serialStart: 1,
  digits: "bn",
  paper: "A4",
  defaultLayout: "four_per_page",
  ocrLang: "ben",
  retentionDays: 90,
};

/** Typed confirmation the user must enter before "delete all my data". */
export const DELETE_ALL_CONFIRM = "সব মুছুন";
