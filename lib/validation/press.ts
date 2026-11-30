import { z } from "zod";
import { SLIP_LAYOUTS, type SlipLayout } from "@/lib/slips/layout";
import { toAsciiDigits } from "@/lib/text";

export const PAPERS = ["A4", "A3"] as const;
export type Paper = (typeof PAPERS)[number];

export type PressFilters = { ward: number | null; layout: SlipLayout; paper: Paper };

const wardSchema = z
  .string()
  .regex(/^[0-9০-৯]{1,2}$/)
  .transform((s) => Number(toAsciiDigits(s)))
  .pipe(z.number().int().min(1).max(99));

/** Press report filters from the URL or a form; bad values fall back to defaults. */
export function parsePressFilters(
  params: Record<string, string | string[] | FormDataEntryValue | null | undefined>,
  defaults: { layout: SlipLayout; paper: Paper },
): PressFilters {
  const one = (k: string) => {
    const v = params[k];
    return typeof v === "string" ? v : Array.isArray(v) ? v[0] : undefined;
  };
  const ward = wardSchema.safeParse(one("ward"));
  const layout = z.enum(SLIP_LAYOUTS).safeParse(one("layout"));
  const paper = z.enum(PAPERS).safeParse(one("paper"));
  return {
    ward: ward.success ? ward.data : null,
    layout: layout.success ? layout.data : defaults.layout,
    paper: paper.success ? paper.data : defaults.paper,
  };
}
