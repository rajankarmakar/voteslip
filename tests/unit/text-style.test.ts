import { describe, expect, test } from "bun:test";
import {
  DEFAULT_STYLES,
  SIZE_LIMITS,
  STYLE_FIELDS,
  STYLE_LAYOUTS,
  WEIGHTS,
  baseOf,
  boldStroke,
  resetStyles,
  resolveStyles,
  sizeLimits,
  styleBookSchema,
  styleChanges,
  styleLayout,
  withStyles,
} from "@/lib/slips/text-style";

describe("slip text sizes and weights", () => {
  test("each design, per-page choice and orientation keeps its own sizes", () => {
    expect(styleLayout("classic", 6, "landscape")).toBe("classic6-landscape");
    expect(styleLayout(undefined, 4, "portrait")).toBe("classic4-portrait");
    expect(styleLayout("banner", 4, "portrait")).toBe("banner4-portrait");
    expect(STYLE_LAYOUTS).toHaveLength(8);
    expect(baseOf("banner6-portrait")).toBe("banner6");
  });

  test("each weight step is clearly heavier than the one before (visible in the small preview too)", () => {
    expect(boldStroke(100, 400)).toBe(0);
    for (let i = 1; i < WEIGHTS.length; i++) {
      expect(boldStroke(100, WEIGHTS[i]) - boldStroke(100, WEIGHTS[i - 1])).toBeGreaterThanOrEqual(1.5);
    }
  });

  test("nothing stored = today's print, which sits inside its own limits", () => {
    for (const layout of STYLE_LAYOUTS) {
      const base = DEFAULT_STYLES[baseOf(layout)];
      expect(resolveStyles({}, layout)).toEqual(base);
      expect(resolveStyles(null, layout)).toEqual(base);
      expect(styleChanges(base, layout)).toBeUndefined();
      for (const k of STYLE_FIELDS) {
        const { min, max } = sizeLimits(layout)[k];
        expect(base[k].size).toBeGreaterThanOrEqual(min);
        expect(base[k].size).toBeLessThanOrEqual(max);
      }
    }
  });

  test("a change applies to its layout only, within that layout's limits", () => {
    const book = { "classic6-landscape": { line1: { size: 36, weight: 700 as const }, footer: { size: 999, weight: 400 as const } } };
    const s = resolveStyles(book, "classic6-landscape");
    expect(s.line1).toEqual({ size: 36, weight: 700 });
    expect(s.footer.size).toBe(SIZE_LIMITS.classic6.footer.max);
    expect(s.line2).toEqual(DEFAULT_STYLES.classic6.line2);
    expect(resolveStyles(book, "classic4-landscape")).toEqual(DEFAULT_STYLES.classic4);
    // portrait keeps its own: today's sizes until changed there
    expect(resolveStyles(book, "classic6-portrait")).toEqual(DEFAULT_STYLES.classic6);
  });

  test("only real changes are stored; going back to the defaults stores nothing", () => {
    const big = { ...DEFAULT_STYLES.banner6, line1: { size: 70, weight: 900 as const } };
    const book = withStyles({}, "banner6-landscape", big);
    expect(book).toEqual({ "banner6-landscape": { line1: { size: 70, weight: 900 } } });
    expect(withStyles(book, "banner6-landscape", DEFAULT_STYLES.banner6)).toEqual({});
  });

  test("reset puts one layout back on its defaults and keeps the others", () => {
    const book = { "classic6-landscape": { line1: { size: 36, weight: 700 as const } }, "classic6-portrait": { line1: { size: 40, weight: 900 as const } } };
    expect(resetStyles(book, "classic6-landscape")).toEqual({ "classic6-portrait": { line1: { size: 40, weight: 900 } } });
    expect(resetStyles(null, "banner4-portrait")).toEqual({});
  });

  test("the browser's input: bad fields and weights are refused, unknown layouts and defaults dropped", () => {
    const L = "classic6-landscape";
    expect(styleBookSchema.safeParse({ [L]: { line1: { size: 30, weight: 600 } } }).success).toBe(false);
    expect(styleBookSchema.safeParse({ [L]: { title: { size: 30, weight: 400 } } }).success).toBe(false);
    expect(styleBookSchema.safeParse({ [L]: { line1: { size: 30.5, weight: 900 } } }).success).toBe(false);
    expect(styleBookSchema.parse({ poster: {}, classic6: { line1: { size: 36, weight: 900 } } })).toEqual({});
    const p = styleBookSchema.parse({ [L]: { line1: { size: 30, weight: 900 }, line2: { size: 22, weight: 700 } }, "banner4-portrait": {} });
    expect(p).toEqual({ [L]: { line2: { size: 22, weight: 700 } } });
  });
});
