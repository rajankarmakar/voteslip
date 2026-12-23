// The sheet's orientation (lib/slips/sheet) and the classic slips' places on it (lib/slips/classic-layout).
import { describe, expect, test } from "bun:test";
import { classicCellOrigin, classicSheet, SLIP_SCALE } from "@/lib/slips/classic-layout";
import { A4_LANDSCAPE, A4_PORTRAIT, legacyOrientation, ptToMm } from "@/lib/slips/sheet";

describe("sheet orientation", () => {
  test("lists from before the choice keep the orientation their design always had", () => {
    expect(legacyOrientation("classic", 6)).toBe("landscape");
    expect(legacyOrientation("classic", 4)).toBe("landscape");
    expect(legacyOrientation(undefined, 4)).toBe("landscape");
    expect(legacyOrientation("banner", 6)).toBe("landscape");
    expect(legacyOrientation("banner", 4)).toBe("portrait");
  });

  test("classic landscape is the approved sheet: 2 columns, 141 mm slips", () => {
    const s = classicSheet(6, "landscape");
    expect(s).toMatchObject({ page: A4_LANDSCAPE, cols: 2, rows: 3, scale: SLIP_SCALE });
    expect(ptToMm(s.slip.w)).toBe(141);
    expect(classicSheet(4).rows).toBe(2);
  });

  test("classic portrait: one column, every slip inside the page, centred, the same shape", () => {
    for (const k of [6, 4] as const) {
      const s = classicSheet(k, "portrait");
      expect(s).toMatchObject({ page: A4_PORTRAIT, cols: 1, rows: k });
      expect(s.slip.w / s.slip.h).toBeCloseTo(classicSheet(k, "landscape").slip.w / classicSheet(k, "landscape").slip.h);
      for (let slot = 0; slot < k; slot++) {
        const at = classicCellOrigin(k, slot, "portrait");
        expect(at.x).toBeCloseTo((A4_PORTRAIT.w - s.slip.w) / 2);
        expect(at.y).toBeGreaterThan(0);
        expect(at.y + s.slip.h).toBeLessThan(A4_PORTRAIT.h);
      }
    }
  });
});
