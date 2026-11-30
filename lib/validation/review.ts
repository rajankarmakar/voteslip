import { z } from "zod";
import { cleanText, toAsciiDigits } from "@/lib/text";

const optionalText = (max: number) =>
  z
    .string()
    .max(max * 4)
    .transform(cleanText)
    .pipe(z.string().max(max))
    .transform((s) => s || null);

/** A reviewer's correction. Stricter than OCR input: name and voter number are required. */
export const voterEditSchema = z
  .object({
    documentId: z.uuid(),
    voterId: z.uuid(),
    name: z.string().max(600).transform(cleanText).pipe(z.string().min(1).max(150)),
    voterNo: z
      .string()
      .max(40)
      .transform((s) => toAsciiDigits(s).replace(/[\s-]/g, ""))
      .pipe(z.string().regex(/^[0-9]{10,17}$/)),
    father: optionalText(150),
    mother: optionalText(150),
    profession: optionalText(100),
    dob: z.union([z.literal(""), z.iso.date()]).transform((s) => s || null),
    address: optionalText(400),
  })
  .strict();

export type VoterEdit = z.infer<typeof voterEditSchema>;

export const listVotersSchema = z
  .object({
    documentId: z.uuid(),
    afterSerial: z.number().int().min(0).max(100_000),
    onlyFlagged: z.boolean(),
  })
  .strict();
