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

const sha256 = z.string().regex(/^[0-9a-f]{64}$/);
// Display only. Path parts stripped; never used to build a storage key.
const fileName = z
  .string()
  .transform((s) => cleanText(s.split(/[\\/]/).pop() ?? "").slice(0, 200))
  .optional();

/**
 * POST /api/uploads/init: a file into the gallery (migration 0016). `sha256` is the browser's
 * hash of the file: when it matches a file the user already has, nothing is uploaded.
 */
export const fileUploadInitSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("pdf"),
      contentType: z.literal("application/pdf"),
      size: z.number().int().positive().max(MAX_PDF_BYTES),
      sha256: sha256.optional(),
      fileName,
    })
    .strict(),
  z
    .object({
      // a poster, re-encoded to JPEG in the browser
      kind: z.literal("image"),
      contentType: z.literal("image/jpeg"),
      size: z.number().int().positive().max(MAX_IMAGE_BYTES),
      sha256: sha256.optional(),
      fileName,
    })
    .strict(),
]);

export type FileUploadInit = z.infer<typeof fileUploadInitSchema>;

/** POST /api/uploads/complete */
export const fileUploadCompleteSchema = z.object({ fileId: z.uuid() }).strict();

/** A new list from a gallery PDF. */
export const newListSchema = z
  .object({
    fileId: z.uuid(),
    /** The list's name: the picked file's name (a re-upload may reuse a file stored under another). */
    fileName,
    year: z.number().int().min(2000).max(2100).nullable().optional(),
    electionType: z.enum(ELECTION_TYPES).nullable().optional(),
    divisionId: optionalId,
    districtId: optionalId,
    upazilaId: optionalId,
    unionId: optionalId,
    wardNo: z.number().int().min(1).max(99).nullable().optional(),
    areaName: shortText(120),
    centerName: shortText(120),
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

export type NewList = z.infer<typeof newListSchema>;

/** A list's poster: a gallery image, or null to take it off. */
export const setPosterSchema = z.object({ documentId: z.uuid(), fileId: z.uuid().nullable() }).strict();
