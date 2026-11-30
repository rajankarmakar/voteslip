import { z } from "zod";
import { SLIP_LAYOUTS } from "@/lib/slips/layout";
import { cleanText, toAsciiDigits } from "@/lib/text";

const ward = z
  .union([z.literal(""), z.string().regex(/^[0-9০-৯]{1,2}$/).transform((s) => Number(toAsciiDigits(s))).pipe(z.number().int().min(1).max(99))])
  .optional()
  .transform((v) => (v === "" || v === undefined ? null : v));
const area = z
  .string()
  .optional()
  .transform((s) => cleanText(s ?? ""))
  .pipe(z.string().max(120))
  .transform((s) => s || null);

/** Who gets a slip (spec §11 "Export"). Needs-review voters are excluded unless asked for. */
export const exportFiltersSchema = z
  .object({
    ward,
    area,
    gender: z.enum(["all", "male", "female"]).optional().default("all"),
    layout: z.enum(SLIP_LAYOUTS),
    // HTML checkbox: "on" when ticked, absent otherwise.
    includeReview: z
      .union([z.literal("on"), z.literal("")])
      .optional()
      .transform((v) => v === "on"),
  })
  .strict();

export type ExportFilters = z.infer<typeof exportFiltersSchema>;

/** Same filters from the URL; any bad value falls back to its default instead of erroring. */
export function parseExportFilters(
  params: Record<string, string | string[] | undefined>,
  defaultLayout: ExportFilters["layout"],
): ExportFilters {
  const one = (k: string) => {
    const v = params[k];
    return Array.isArray(v) ? v[0] : v;
  };
  const pick = <T>(schema: z.ZodType<T>, v: unknown, fallback: T): T => {
    const r = schema.safeParse(v);
    return r.success ? r.data : fallback;
  };
  return {
    ward: pick(ward, one("ward"), null),
    area: pick(area, one("area"), null),
    gender: pick(z.enum(["all", "male", "female"]), one("gender"), "all"),
    layout: pick(z.enum(SLIP_LAYOUTS), one("layout"), defaultLayout),
    includeReview: one("includeReview") === "on",
  };
}

/** What export_log.filters stores: the filters plus the design used. */
export const storedExportSchema = z.object({
  ward: z.number().int().nullable(),
  area: z.string().nullable(),
  gender: z.enum(["all", "male", "female"]),
  includeReview: z.boolean(),
  candidateId: z.uuid().nullable(),
  formatId: z.uuid().nullable(),
});

export type StoredExport = z.infer<typeof storedExportSchema>;

export const exportIdSchema = z.uuid();
export const exportPartSchema = z.coerce.number().int().min(1).max(10_000).catch(1);
