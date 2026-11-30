import { z } from "zod";
import { cleanText } from "@/lib/text";

const optional = (max: number) =>
  z
    .string()
    .optional() // absent → null (Zod's .default() would skip the transforms)
    .transform((s) => cleanText(s ?? ""))
    .pipe(z.string().max(max))
    .transform((s) => s || null);

/** Slip text format (spec §5 `slip_formats`). Lengths match the DB checks. */
export const formatSchema = z
  .object({
    id: z.union([z.uuid(), z.literal("")]).optional(),
    name: z.string().transform(cleanText).pipe(z.string().min(1).max(80)),
    header1: optional(200),
    header2: optional(200),
    body1: optional(300),
    body2: optional(300),
    body3: optional(300),
    footer1: optional(200),
    footer2: optional(200),
    // HTML checkbox: "on" when ticked, absent otherwise.
    isActive: z
      .union([z.literal("on"), z.literal("")])
      .optional()
      .transform((v) => v === "on"),
  })
  .strict();

export type FormatInput = z.infer<typeof formatSchema>;

export const FORMAT_TEXT_FIELDS = ["header1", "header2", "body1", "body2", "body3", "footer1", "footer2"] as const;
export type FormatTextField = (typeof FORMAT_TEXT_FIELDS)[number];

export const formatIdSchema = z.uuid();
