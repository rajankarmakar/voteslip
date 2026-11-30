import { z } from "zod";
import { cleanText, toAsciiDigits } from "@/lib/text";

const required = (max: number) => z.string().transform(cleanText).pipe(z.string().min(1).max(max));
const optional = (max: number) =>
  z
    .string()
    .optional() // absent → null (Zod's .default() would skip the transforms)
    .transform((s) => cleanText(s ?? ""))
    .pipe(z.string().max(max))
    .transform((s) => s || null);

/** "2027-01-15" (also with Bangla digits) → same string, only if it is a real calendar date. */
const electionDate = z
  .string()
  .optional()
  .transform((s) => toAsciiDigits(cleanText(s ?? "")))
  .refine((s) => {
    if (s === "") return true;
    const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return false;
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const dt = new Date(Date.UTC(y, mo - 1, d));
    return y >= 2000 && y <= 2100 && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
  })
  .transform((s) => s || null);

/** Candidate form (spec §5 `candidates`). Lengths match the DB checks. */
export const candidateSchema = z
  .object({
    id: z.union([z.uuid(), z.literal("")]).optional(),
    position: required(80),
    name: required(120),
    symbolName: optional(60),
    slogan: optional(200),
    electionDate,
  })
  .strict();

export type CandidateInput = z.infer<typeof candidateSchema>;

export const candidateIdSchema = z.uuid();

/** Remove the candidate's photo or symbol. */
export const removeImageSchema = z.object({ candidateId: z.uuid(), kind: z.enum(["photo", "symbol"]) }).strict();
