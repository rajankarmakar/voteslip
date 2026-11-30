import { z } from "zod";
import { cleanText, toAsciiDigits } from "@/lib/text";

export const DOC_STATUSES = ["pending", "uploaded", "processing", "ocr_done", "reviewed"] as const;

/** Filters from the URL (?q=&ward=&gender=&status=&page=). Bad values fall back to "all". */
export const documentFiltersSchema = z.object({
  q: z
    .string()
    .transform((s) => cleanText(s).slice(0, 80))
    .catch(""),
  ward: z.coerce.number().int().min(1).max(99).optional().catch(undefined),
  gender: z.enum(["male", "female"]).optional().catch(undefined),
  status: z.enum(DOC_STATUSES).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
});

export type DocumentFilters = z.infer<typeof documentFiltersSchema>;

export function parseDocumentFilters(params: Record<string, string | string[] | undefined>): DocumentFilters {
  const one = (k: string) => {
    const v = params[k];
    const s = Array.isArray(v) ? v[0] : v;
    return s === "" ? undefined : s;
  };
  return documentFiltersSchema.parse({
    q: one("q") ?? "",
    ward: one("ward") ? toAsciiDigits(one("ward")!) : undefined,
    gender: one("gender"),
    status: one("status"),
    page: one("page") ?? 1,
  });
}

export const documentIdSchema = z.uuid();

/** Bulk delete: the ids selected on one page (at most the largest page size). */
export const documentIdsSchema = z.array(z.uuid()).min(1).max(500);
