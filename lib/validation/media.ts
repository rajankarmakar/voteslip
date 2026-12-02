import { z } from "zod";
import { cleanText } from "@/lib/text";

/** The media page's orders: newest, oldest, name (A–Z), size (largest first), most used. */
export const MEDIA_SORTS = ["new", "old", "name", "size", "used"] as const;
export type MediaSort = (typeof MEDIA_SORTS)[number];

/**
 * Filters of the media page from the URL (?t=pdf|image&q=&sort=). Bad values fall back to
 * all files / newest first, never an error. Page and size: lib/pagination.
 */
export const mediaFiltersSchema = z.object({
  t: z.enum(["pdf", "image"]).optional().catch(undefined),
  q: z
    .string()
    .transform((s) => cleanText(s).slice(0, 80))
    .catch(""),
  sort: z.enum(MEDIA_SORTS).catch("new"),
});

export type MediaFilters = z.infer<typeof mediaFiltersSchema>;

export function parseMediaFilters(params: Record<string, string | string[] | undefined>): MediaFilters {
  const one = (k: string) => {
    const v = params[k];
    const s = Array.isArray(v) ? v[0] : v;
    return s === "" ? undefined : s;
  };
  return mediaFiltersSchema.parse({ t: one("t"), q: one("q") ?? "", sort: one("sort") });
}
