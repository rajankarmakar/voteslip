import { z } from "zod";
import { cleanText, toAsciiDigits } from "@/lib/text";
import { SLIP_DESIGNS } from "@/lib/validation/slip";

/** The PDF states the generated-PDF list can be filtered by (what the database stores). */
export const LIST_STATES = ["done", "making", "none", "problem"] as const;
export type ListState = (typeof LIST_STATES)[number];
export const LIST_SORTS = ["date", "name", "ward", "voters"] as const;
export type ListSort = (typeof LIST_SORTS)[number];

/**
 * Filters of the generated-PDF list from the URL (?q=&ward=&gender=&design=&st=&since=&sort=&dir=).
 * Bad values fall back to "all" / newest first, never an error. Page and size: lib/pagination.
 */
export const listFiltersSchema = z.object({
  q: z
    .string()
    .transform((s) => cleanText(s).slice(0, 80))
    .catch(""),
  ward: z.coerce.number().int().min(1).max(99).optional().catch(undefined),
  gender: z.enum(["male", "female"]).optional().catch(undefined),
  design: z.enum(SLIP_DESIGNS).optional().catch(undefined),
  st: z.enum(LIST_STATES).optional().catch(undefined),
  since: z.enum(["today", "7d", "30d"]).optional().catch(undefined),
  sort: z.enum(LIST_SORTS).catch("date"),
  dir: z.enum(["asc", "desc"]).catch("desc"),
});

export type ListFilters = z.infer<typeof listFiltersSchema>;

export function parseListFilters(params: Record<string, string | string[] | undefined>): ListFilters {
  const one = (k: string) => {
    const v = params[k];
    const s = Array.isArray(v) ? v[0] : v;
    return s === "" ? undefined : s;
  };
  return listFiltersSchema.parse({
    q: one("q") ?? "",
    ward: one("ward") ? toAsciiDigits(one("ward")!) : undefined,
    gender: one("gender"),
    design: one("design"),
    st: one("st"),
    since: one("since"),
    sort: one("sort"),
    dir: one("dir"),
  });
}

export const documentIdSchema = z.uuid();

/** Bulk delete: the ids selected on one page (at most the largest page size). */
export const documentIdsSchema = z.array(z.uuid()).min(1).max(500);
