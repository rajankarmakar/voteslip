// The banner design's slip layout (lib/slips/banner-layout), shared by the PDF and the preview.
import { describe, expect, test } from "bun:test";
import { BANNER, BANNERS, bannerLayout, bannerSlotTopLeft, bannerSpec, bestPicture, maxBannerH } from "@/lib/slips/banner-layout";
import { ORIENTATIONS } from "@/lib/slips/sheet";

const MAX_BANNER_H = maxBannerH(6);

const inner = BANNER.w - 2 * BANNER.border;

describe("banner slip layout", () => {
  test("a wide picture spans the full width, keeps its shape, and sets the banner's height", () => {
    const L = bannerLayout({ w: 2000, h: 1000 });
    expect(L.picture).toEqual({ x: BANNER.border, y: BANNER.border, w: inner, h: inner / 2 });
    expect(L.banner.h).toBe(inner / 2);
    expect(L.rule.y).toBe(BANNER.border + inner / 2); // the rule sits right under the picture
  });

  test("a squarer picture gets the tallest banner, centred whole; the voter box keeps its minimum", () => {
    const L = bannerLayout({ w: 367, h: 326 });
    expect(L.banner.h).toBe(MAX_BANNER_H);
    expect(L.picture!.h).toBeCloseTo(MAX_BANNER_H);
    expect(L.picture!.w / L.picture!.h).toBeCloseTo(367 / 326);
    expect(L.picture!.x - BANNER.border).toBeCloseTo(BANNER.w - BANNER.border - (L.picture!.x + L.picture!.w));
    expect(L.voter.h).toBeCloseTo(BANNER.minVoterH);
  });

  test("rows and voter box stay inside the slip; no picture: fixed text banner", () => {
    for (const pic of [null, { w: 1, h: 1 }, { w: 10, h: 1 }, { w: 3, h: 2 }]) {
      const L = bannerLayout(pic);
      expect(L.row2).toBeGreaterThan(L.row1);
      expect(L.voter.y).toBeGreaterThan(L.row2);
      expect(L.voter.h).toBeGreaterThanOrEqual(BANNER.minVoterH - 1e-9);
      expect(L.voter.y + L.voter.h).toBeLessThanOrEqual(BANNER.h);
    }
    expect(bannerLayout(null)).toMatchObject({ picture: null, banner: { h: BANNER.textBannerH } });
  });

  test("slots run down each column: 3 columns × 2 rows", () => {
    expect(bannerSlotTopLeft(1).x).toBe(bannerSlotTopLeft(0).x);
    expect(bannerSlotTopLeft(1).y).toBeGreaterThan(bannerSlotTopLeft(0).y);
    expect(bannerSlotTopLeft(2).y).toBe(bannerSlotTopLeft(0).y);
    expect(bannerSlotTopLeft(4).x).toBeGreaterThan(bannerSlotTopLeft(2).x);
  });

  test("4 per page: 2 × 2 on A4 portrait, all inside the sheet; a near-square picture fills the width", () => {
    const B = BANNERS[4].portrait;
    expect(bannerSpec(4)).toBe(B); // 4 per page was always portrait
    for (let slot = 0; slot < 4; slot++) {
      const tl = bannerSlotTopLeft(slot, 4);
      expect(tl.x).toBeGreaterThan(0);
      expect(tl.y).toBeGreaterThan(0);
      expect(tl.x + B.w).toBeLessThan(B.sheet.w);
      expect(tl.y + B.h).toBeLessThan(B.sheet.h);
    }
    expect(bannerSlotTopLeft(1, 4).x).toBe(bannerSlotTopLeft(0, 4).x); // down the column first
    expect(bannerSlotTopLeft(2, 4).y).toBe(bannerSlotTopLeft(0, 4).y);
    const L = bannerLayout({ w: 367, h: 326 }, 4);
    expect(L.picture!.w).toBe(B.w - 2 * B.border);
    expect(L.voter.h).toBeGreaterThanOrEqual(B.minVoterH);
  });

  test("every sheet, either way up: slots inside the A4 page, apart, voter box readable", () => {
    for (const k of [6, 4] as const) {
      for (const o of ORIENTATIONS) {
        const B = bannerSpec(k, o);
        expect(B.cols * B.rows).toBe(k);
        expect(B.sheet.w > B.sheet.h).toBe(o === "landscape");
        for (let slot = 0; slot < k; slot++) {
          const tl = bannerSlotTopLeft(slot, k, o);
          expect(tl.x).toBeGreaterThan(0);
          expect(tl.y).toBeGreaterThan(0);
          expect(tl.x + B.w).toBeLessThan(B.sheet.w);
          expect(tl.y + B.h).toBeLessThan(B.sheet.h);
        }
        for (const pic of [null, { w: 1, h: 1 }, { w: 3, h: 1 }, { w: 1, h: 2 }]) {
          const L = bannerLayout(pic, k, o);
          expect(L.voter.h).toBeGreaterThanOrEqual(B.minVoterH - 1e-9);
          expect(L.voter.y + L.voter.h).toBeLessThanOrEqual(B.h);
        }
      }
    }
  });

  test("the best picture fills the banner exactly: full width at the tallest banner", () => {
    for (const k of [6, 4] as const) {
      for (const o of ORIENTATIONS) {
        const B = bannerSpec(k, o);
        const { ratio, px } = bestPicture(k, o);
        expect(Math.max(px.w, px.h)).toBe(1600); // the size a poster is stored at
        const L = bannerLayout({ w: ratio * 1000, h: 1000 }, k, o);
        expect(L.picture!.w).toBeCloseTo(B.w - 2 * B.border);
        expect(L.banner.h).toBeCloseTo(maxBannerH(k, o));
        expect(px.w / px.h).toBeCloseTo(ratio, 1);
      }
    }
    // the shapes the form shows
    expect(bestPicture(6, "landscape").px).toEqual({ w: 1600, h: 1000 });
    expect(bestPicture(4, "landscape").ratio).toBeGreaterThan(bestPicture(4, "portrait").ratio);
  });
});
