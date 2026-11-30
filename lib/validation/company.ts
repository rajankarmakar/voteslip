import { z } from "zod";
import { cleanText, toAsciiDigits } from "@/lib/text";

const optional = (max: number) =>
  z
    .string()
    .optional()
    .transform((s) => cleanText(s ?? ""))
    .pipe(z.string().max(max))
    .transform((s) => s || null);

/**
 * Bangladeshi mobile: accepts Bangla digits, spaces, dashes and a +880 / 880 prefix.
 * Stored as 11 ASCII digits "01XXXXXXXXX". Empty → null.
 */
export const mobileSchema = z
  .string()
  .optional()
  .transform((s) => toAsciiDigits(cleanText(s ?? "")).replace(/[\s-]/g, ""))
  .transform((s) => s.replace(/^\+?880(?=1)/, "0"))
  .refine((s) => s === "" || /^01[3-9]\d{8}$/.test(s))
  .transform((s) => s || null);

/** Company profile form (spec §5 `company_profile`). Lengths match the DB checks. */
export const companySchema = z
  .object({
    name: optional(120),
    address: optional(300),
    mobile: mobileSchema,
  })
  .strict();

export type CompanyInput = z.infer<typeof companySchema>;
