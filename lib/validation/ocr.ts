import { z } from "zod";
import { cleanText, toAsciiDigits } from "@/lib/text";

// OCR output comes from the browser and is UNTRUSTED (spec §7): validated exactly like typed input.

const text = (max: number) =>
  z
    .string()
    .max(max * 4) // generous raw cap before cleaning
    .transform(cleanText)
    .pipe(z.string().max(max))
    .transform((s) => s || null)
    .nullable();

const fraction = z.number().min(0).max(1);

export const ocrVoterSchema = z
  .object({
    serialNo: z.number().int().min(1).max(100_000),
    name: text(150),
    // Invalid OCR numbers are stored as null (and flagged) rather than rejected, so the box is not lost.
    voterNo: z
      .string()
      .max(40)
      .nullable()
      .transform((s) => {
        const d = s ? toAsciiDigits(s).replace(/\D/g, "") : "";
        return /^[0-9]{10,17}$/.test(d) ? d : null;
      }),
    father: text(150),
    mother: text(150),
    profession: text(100),
    dob: z.iso.date().nullable(),
    address: text(400),
    bbox: z.object({ x: fraction, y: fraction, w: fraction, h: fraction }).strict(),
    ocrConfidence: z.number().min(0).max(100),
    needsReview: z.boolean(),
    // flag codes from lib/ocr/parse + pipeline, e.g. "dob_mixed_digits", "missing:mother,address"
    issues: z.array(z.string().regex(/^[a-z_]+(:[a-zA-Z,]+)?$/).max(80)).max(12).default([]),
  })
  .strict();

export const saveOcrPageSchema = z
  .object({
    documentId: z.uuid(),
    pageNo: z.number().int().min(1).max(2000),
    voters: z.array(ocrVoterSchema).max(60),
  })
  .strict()
  .refine((p) => new Set(p.voters.map((v) => v.serialNo)).size === p.voters.length, "duplicate serials");

export type SaveOcrPage = z.infer<typeof saveOcrPageSchema>;

export const finishOcrSchema = z
  .object({
    documentId: z.uuid(),
    pageCount: z.number().int().min(1).max(2000),
    expectedCount: z.number().int().min(0).max(100_000).nullable(),
  })
  .strict();
