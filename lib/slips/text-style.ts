import { z } from "zod";
import { ORIENTATIONS, type Orientation } from "@/lib/slips/sheet";

// How big and how bold each typed slip line prints (migration 0025). The sizes are in each
// design's own units (a classic slip is 1120 px wide; a banner slip is laid out in 0.1 mm), so
// one number means different things in different layouts. Each layout (design × slips per page ×
// orientation: a portrait classic slip prints about 0.73× as large) therefore keeps its own sizes.
// Each change is saved to the user's settings at once, and copied into each new list. Only what differs from the defaults is stored: a list left on
// the defaults prints, and fingerprints, exactly as before.

export const STYLE_FIELDS = ["line1", "line2", "center", "area", "ward", "footer"] as const;
export type StyleField = (typeof STYLE_FIELDS)[number];

/** Kalpurush has one weight; heavier ones are drawn: each glyph is also stroked. */
export const WEIGHTS = [400, 500, 700, 900] as const;
export type Weight = (typeof WEIGHTS)[number];

/**
 * Drawn-bold stroke width for each weight, as a fraction of the em. Spaced so that each step
 * shows on paper and in the small preview (a straight line from 400 left 500 looking like 400).
 */
export const STROKE_EM: Record<Weight, number> = { 400: 0, 500: 0.02, 700: 0.04, 900: 0.06 };

/** The heaviest stroke (weight 900). */
export const BOLD_STROKE_EM = STROKE_EM[900];

/** Stroke width of drawn bold at `size`, in the same units (0 at weight 400). PDF and previews alike. */
export const boldStroke = (size: number, weight: number) => size * (STROKE_EM[weight as Weight] ?? 0);

export type FieldStyle = { size: number; weight: Weight };
export type TextStyles = Record<StyleField, FieldStyle>;

/** Design × slips per page: what the defaults and limits depend on. */
export const STYLE_BASES = ["classic6", "classic4", "banner6", "banner4"] as const;
export type StyleBase = (typeof STYLE_BASES)[number];

/** What the user's sizes are kept by: the base, either way up. */
export type StyleLayout = `${StyleBase}-${Orientation}`;
export const STYLE_LAYOUTS = STYLE_BASES.flatMap((b) => ORIENTATIONS.map((o) => `${b}-${o}` as StyleLayout));

/** What is stored: per layout, only the fields the user changed. */
export type StyleBook = Partial<Record<StyleLayout, Partial<TextStyles>>>;

export function styleLayout(design: "classic" | "banner" | undefined, perPage: 4 | 6, orientation: Orientation): StyleLayout {
  return `${design ?? "classic"}${perPage}-${orientation}`;
}

export const baseOf = (layout: StyleLayout): StyleBase => layout.split("-")[0] as StyleBase;

const f = (size: number, weight: Weight): FieldStyle => ({ size, weight });

/** Today's print: the values lib/pdf/slip.ts and the previews used before sizes could change. */
export const DEFAULT_STYLES: Record<StyleBase, TextStyles> = {
  classic6: { line1: f(30, 900), line2: f(20, 700), center: f(19, 400), area: f(19, 400), ward: f(19, 400), footer: f(17, 400) },
  classic4: { line1: f(30, 900), line2: f(24, 700), center: f(23, 400), area: f(23, 400), ward: f(23, 400), footer: f(21, 400) },
  banner6: { line1: f(62, 900), line2: f(46, 700), center: f(36, 500), area: f(36, 500), ward: f(36, 500), footer: f(36, 500) },
  banner4: { line1: f(62, 900), line2: f(46, 700), center: f(40, 500), area: f(40, 500), ward: f(40, 500), footer: f(36, 500) },
};

type Range = { min: number; max: number };
const r = (min: number, max: number): Range => ({ min, max });

/**
 * Sizes each layout can hold. Classic: bigger lines take room from the voter box, which then
 * prints smaller, so they stop at about 1.4×. Banner: centre, area and ward sit in fixed rows
 * (56 or 50 units tall), so they stop where a line still fits its row; the headline stops at 70,
 * past which the sample headline no longer fits even a 4-per-page slip's width. A line too long
 * for its width shrinks to fit (lib/pdf/text fitLine), so a size is the most a line prints at.
 */
export const SIZE_LIMITS: Record<StyleBase, Record<StyleField, Range>> = {
  classic6: { line1: r(18, 42), line2: r(12, 28), center: r(12, 26), area: r(12, 26), ward: r(12, 26), footer: r(10, 24) },
  classic4: { line1: r(18, 44), line2: r(14, 34), center: r(14, 32), area: r(14, 32), ward: r(14, 32), footer: r(12, 30) },
  banner6: { line1: r(36, 70), line2: r(28, 64), center: r(24, 40), area: r(24, 40), ward: r(24, 40), footer: r(24, 50) },
  banner4: { line1: r(36, 70), line2: r(28, 64), center: r(26, 44), area: r(26, 44), ward: r(26, 44), footer: r(24, 50) },
};

/** A layout's size limits. */
export const sizeLimits = (layout: StyleLayout) => SIZE_LIMITS[baseOf(layout)];

const clamp = (n: number, { min, max }: Range) => Math.min(max, Math.max(min, Math.round(n)));

/** The full styles a layout prints with: the stored changes over the defaults, within limits. */
export function resolveStyles(book: StyleBook | null | undefined, layout: StyleLayout): TextStyles {
  const base = DEFAULT_STYLES[baseOf(layout)];
  const limits = sizeLimits(layout);
  const mine = book?.[layout] ?? {};
  const out = {} as TextStyles;
  for (const k of STYLE_FIELDS) {
    const s = mine[k];
    out[k] = {
      size: s ? clamp(s.size, limits[k]) : base[k].size,
      weight: s && (WEIGHTS as readonly number[]).includes(s.weight) ? s.weight : base[k].weight,
    };
  }
  return out;
}

/** Only the fields that differ from the layout's defaults; undefined when none do. */
export function styleChanges(styles: TextStyles, layout: StyleLayout): Partial<TextStyles> | undefined {
  const base = DEFAULT_STYLES[baseOf(layout)];
  const out: Partial<TextStyles> = {};
  for (const k of STYLE_FIELDS) {
    if (styles[k].size !== base[k].size || styles[k].weight !== base[k].weight) out[k] = styles[k];
  }
  return Object.keys(out).length ? out : undefined;
}

/** A stored book with one layout's styles replaced (defaults are not stored). */
export function withStyles(book: StyleBook | null | undefined, layout: StyleLayout, styles: TextStyles): StyleBook {
  const next: StyleBook = { ...(book ?? {}) };
  const changes = styleChanges(styles, layout);
  if (changes) next[layout] = changes;
  else delete next[layout];
  return next;
}

const fieldStyle = z
  .object({
    size: z.number().int().min(8).max(120),
    weight: z.union([z.literal(400), z.literal(500), z.literal(700), z.literal(900)]),
  })
  .strict();
const layoutStyles = z.object(Object.fromEntries(STYLE_FIELDS.map((k) => [k, fieldStyle.optional()]))).strict();

/** A book with one layout back on its defaults. */
export function resetStyles(book: StyleBook | null | undefined, layout: StyleLayout): StyleBook {
  const next: StyleBook = { ...(book ?? {}) };
  delete next[layout];
  return next;
}

/**
 * Input from the browser. Sizes outside a layout's limits are pulled in by resolveStyles. Unknown
 * layout keys are dropped, not refused, so a book from an older form still saves.
 */
export const styleBookSchema = z
  .object(Object.fromEntries(STYLE_LAYOUTS.map((k) => [k, layoutStyles.optional()])))
  .transform((book) => {
    // keep only real changes, each within its layout's limits
    let out: StyleBook = {};
    for (const layout of STYLE_LAYOUTS) {
      if (book[layout]) out = withStyles(out, layout, resolveStyles({ [layout]: book[layout] } as StyleBook, layout));
    }
    return out;
  });
