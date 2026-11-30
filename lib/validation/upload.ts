import { z } from "zod";
import { MAX_IMAGE_BYTES, MAX_PDF_BYTES } from "@/lib/files";
import { cleanText, toAsciiDigits } from "@/lib/text";

export const ELECTION_TYPES = ["union_parishad", "upazila_parishad", "pourashava", "city_corporation", "national"] as const;

const optionalId = z.number().int().positive().max(1_000_000).nullable().optional();
const shortText = (max: number) =>
  z
    .string()
    .transform(cleanText)
    .pipe(z.string().max(max))
    .transform((s) => s || null)
    .nullable()
    .optional();

/** POST /api/uploads/init for a voter-list PDF. */
export const pdfUploadInitSchema = z
  .object({
    contentType: z.literal("application/pdf"),
    size: z.number().int().positive().max(MAX_PDF_BYTES),
    sha256: z.string().regex(/^[0-9a-f]{64}$/).optional(),
    // Display only. Path parts stripped; never used to build a storage key.
    fileName: z
      .string()
      .transform((s) => cleanText(s.split(/[\\/]/).pop() ?? "").slice(0, 200))
      .optional(),
    year: z.number().int().min(2000).max(2100).nullable().optional(),
    electionType: z.enum(ELECTION_TYPES).nullable().optional(),
    divisionId: optionalId,
    districtId: optionalId,
    upazilaId: optionalId,
    unionId: optionalId,
    wardNo: z.number().int().min(1).max(99).nullable().optional(),
    areaName: shortText(120),
    areaNo: z
      .string()
      .transform((s) => toAsciiDigits(cleanText(s)))
      .pipe(z.string().max(20))
      .transform((s) => s || null)
      .nullable()
      .optional(),
    gender: z.enum(["male", "female"]),
  })
  .strict();

export type PdfUploadInit = z.infer<typeof pdfUploadInitSchema>;

export const uploadCompleteSchema = z.object({ documentId: z.uuid() }).strict();

const imageFile = {
  contentType: z.enum(["image/jpeg", "image/webp"]),
  size: z.number().int().positive().max(MAX_IMAGE_BYTES),
};

/** POST /api/uploads/init for a candidate photo/symbol or the company logo (re-encoded in the browser). */
export const imageUploadInitSchema = z.union([
  z.object({ kind: z.enum(["photo", "symbol"]), candidateId: z.uuid(), ...imageFile }).strict(),
  z.object({ kind: z.literal("logo"), ...imageFile }).strict(),
]);

export type ImageUploadInit = z.infer<typeof imageUploadInitSchema>;

export const imageUploadCompleteSchema = z.object({ uploadId: z.uuid() }).strict();
