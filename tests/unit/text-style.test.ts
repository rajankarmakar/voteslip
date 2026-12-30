import { describe, expect, test } from "bun:test";
import {
  DEFAULT_STYLES,
  SIZE_LIMITS,
  STYLE_FIELDS,
  STYLE_LAYOUTS,
  resolveStyles,
  styleBookSchema,
  styleChanges,
  styleLayout,
  withStyles,
} from "@/lib/slips/text-style";

describe("slip text sizes and weights", () => {
  test("each design and per-page choice keeps its own sizes", () => {
    expect(styleLayout("classic", 6)).toBe("classic6");
    expect(styleLayout(undefined, 4)).toBe("classic4");
    expect(styleLayout("banner", 4)).toBe("banner4");
  });

  test("nothing stored = today's print, which sits inside its own limits", () => {
    for (const layout of STYLE_LAYOUTS) {
      expect(resolveStyles({}, layout)).toEqual(DEFAULT_STYLES[layout]);
      expect(resolveStyles(null, layout)).toEqual(DEFAULT_STYLES[layout]);
      expect(styleChanges(DEFAULT_STYLES[layout], layout)).toBeUndefined();
      for (const k of STYLE_FIELDS) {
        const { min, max } = SIZE_LIMITS[layout][k];
        expect(DEFAULT_STYLES[layout][k].size).toBeGreaterThanOrEqual(min);
        expect(DEFAULT_STYLES[layout][k].size).toBeLessThanOrEqual(max);
      }
    }
  });

  test("a change applies to its layout only, within that layout's limits", () => {
    const book = { classic6: { line1: { size: 36, weight: 700 as const }, footer: { size: 999, weight: 400 as const } } };
    const s = resolveStyles(book, "classic6");
    expect(s.line1).toEqual({ size: 36, weight: 700 });
    expect(s.footer.size).toBe(SIZE_LIMITS.classic6.footer.max);
    expect(s.line2).toEqual(DEFAULT_STYLES.classic6.line2);
    expect(resolveStyles(book, "classic4")).toEqual(DEFAULT_STYLES.classic4);
  });

  test("only real changes are stored; going back to the defaults stores nothing", () => {
    const big = { ...DEFAULT_STYLES.banner6, line1: { size: 70, weight: 900 as const } };
    const book = withStyles({}, "banner6", big);
    expect(book).toEqual({ banner6: { line1: { size: 70, weight: 900 } } });
    expect(withStyles(book, "banner6", DEFAULT_STYLES.banner6)).toEqual({});
  });

  test("the browser's input: unknown keys and bad weights are refused, defaults dropped", () => {
    expect(styleBookSchema.safeParse({ classic6: { line1: { size: 30, weight: 600 } } }).success).toBe(false);
    expect(styleBookSchema.safeParse({ poster: {} }).success).toBe(false);
    expect(styleBookSchema.safeParse({ classic6: { title: { size: 30, weight: 400 } } }).success).toBe(false);
    expect(styleBookSchema.safeParse({ classic6: { line1: { size: 30.5, weight: 900 } } }).success).toBe(false);
    const p = styleBookSchema.parse({ classic6: { line1: { size: 30, weight: 900 }, line2: { size: 22, weight: 700 } }, banner4: {} });
    expect(p).toEqual({ classic6: { line2: { size: 22, weight: 700 } } });
  });
});
