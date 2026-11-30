import { z } from "zod";
import { IMAGE_COLORS, POSTER_FIELDS, type PosterField } from "@/lib/poster/fields";
import { cleanText } from "@/lib/text";

const optional = (max: number) =>
  z
    .string()
    .optional()
    .transform((s) => cleanText(s ?? ""))
    .pipe(z.string().max(max))
    .transform((s) => s || null);

/** Multi-line text (slogan): each line cleaned, at most 3 lines. */
const lines = (max: number, maxLines: number) =>
  z
    .string()
    .optional()
    .transform((s) =>
      (s ?? "")
        .replace(/\r\n?/g, "\n")
        .split("\n")
        .map(cleanText)
        .join("\n")
        .replace(/^\n+|\n+$/g, ""),
    )
    .pipe(
      z
        .string()
        .max(max)
        .refine((s) => s.split("\n").length <= maxLines),
    )
    .transform((s) => s || null);

const posterShape = Object.fromEntries(
  POSTER_FIELDS.map((f) => [f.key, "multiline" in f && f.multiline ? lines(f.max, 3) : optional(f.max)]),
) as Record<PosterField, ReturnType<typeof optional>>;

/** Slip format = the campaign poster's texts (spec §5 `slip_formats`, migration 0009). */
export const formatSchema = z
  .object({
    id: z.union([z.uuid(), z.literal("")]).optional(),
    name: z.string().transform(cleanText).pipe(z.string().min(1).max(80)),
    ...posterShape,
    imageColor: z.enum(IMAGE_COLORS).optional().transform((v) => v ?? "bw"),
    // HTML checkbox: "on" when ticked, absent otherwise.
    isActive: z
      .union([z.literal("on"), z.literal("")])
      .optional()
      .transform((v) => v === "on"),
  })
  .strict();

export type FormatInput = z.infer<typeof formatSchema>;

export const FORMAT_TEXT_FIELDS = POSTER_FIELDS.map((f) => f.key);
export type FormatTextField = PosterField;

export const formatIdSchema = z.uuid();
