import { z } from "zod";
import { cleanText } from "@/lib/text";
import { ORIENTATIONS } from "@/lib/slips/sheet";
import { styleBookSchema } from "@/lib/slips/text-style";

// Text printed on every slip of a list. All of it is typed by the user; none comes from the
// voter list. Each field is one printed line, so line breaks become spaces.

export const PER_PAGE = [6, 4] as const;
export const SLIP_LIMITS = { line1: 80, line2: 100, footer: 80, centerName: 120, areaName: 120 } as const;

const oneLine = (max: number) =>
  z
    .string()
    .transform((s) => cleanText(s.replace(/[\r\n]+/g, " ")))
    .pipe(z.string().max(max));

const perPage = z.coerce.number().pipe(z.union([z.literal(6), z.literal(4)]));

/** Shared defaults (settings) and each list's own copy. */
export const slipTextShape = {
  slipLine1: oneLine(SLIP_LIMITS.line1),
  slipLine2: oneLine(SLIP_LIMITS.line2),
  slipFooter: oneLine(SLIP_LIMITS.footer),
  perPage,
  /** Sizes and weights (migration 0025). Absent = unchanged. */
  textStyle: styleBookSchema.optional(),
};

export const slipTextSchema = z.object(slipTextShape).strict();
export type SlipText = z.infer<typeof slipTextSchema>;

/** The approved design's sample text (migration 0015 sets the same column defaults). */
export const DEFAULT_SLIP_TEXT: SlipText = {
  slipLine1: "আসন্ন ত্রয়োদশ জাতীয় সংসদ নির্বাচন-২০২৬",
  slipLine2: "কুমিল্লা-০৭ (চান্দিনা) আসন",
  slipFooter: "কম্পিউটার ভিশন ট্রেড — 01894892164",
  perPage: 6,
};

/** What the new slip form's centre, area and ward start with; the user changes them per list. */
export const DEFAULT_LIST_PLACE = {
  centerName: "বরকইট সরকারি প্রাথমিক বিদ্যালয়",
  areaName: "শীতলপুর",
  wardNo: 9,
} as const;

const optionalLine = (max: number) => oneLine(max).transform((s) => s || null);

export const SLIP_DESIGNS = ["classic", "banner"] as const;

/** One list's details form. Ward: 1–99, or "" / null for none. */
export const listDetailsSchema = z
  .object({
    ...slipTextShape,
    centerName: optionalLine(SLIP_LIMITS.centerName),
    areaName: optionalLine(SLIP_LIMITS.areaName),
    wardNo: z
      .union([z.literal(""), z.null(), z.coerce.number().int().min(1).max(99)])
      .transform((v) => (v === "" || v === null ? null : v)),
    /** Only for the list's own label (মহিলা/পুরুষ); not printed. Absent = unchanged. */
    gender: z.enum(["male", "female"]).optional(),
    /** Absent = unchanged. */
    design: z.enum(SLIP_DESIGNS).optional(),
    /** The sheet, A4 portrait or landscape (migration 0020). Absent = unchanged. */
    orientation: z.enum(ORIENTATIONS).optional(),
  })
  .strict();

export type ListDetails = z.infer<typeof listDetailsSchema>;

/** The public QR code in /p/<code> (migration 0013). */
export const qrCodeSchema = z.string().regex(/^[0-9a-f]{16}$/);
