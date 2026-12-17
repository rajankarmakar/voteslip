// The banner design's slip layout (lib/slips/banner-layout), shared by the PDF and the preview.
import { describe, expect, test } from "bun:test";
import { BANNER, BANNERS, bannerLayout, bannerSlotTopLeft, maxBannerH } from "@/lib/slips/banner-layout";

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
    const B = BANNERS[4];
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
});
