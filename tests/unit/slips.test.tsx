// Slip layout + serial helpers and template escaping (spec §11, §15 #8).
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { paginate, perPage, isSlipLayout } from "@/lib/slips/layout";
import { fmtDate, fmtSerial, slipSerial } from "@/lib/slips/serial";
import { DEFAULT_POSTER_TEXTS } from "@/lib/poster/fields";
import { SlipPage, type SlipContext } from "@/lib/slips/templates";
import { slipDesignSchema } from "@/lib/validation/designs";

describe("layout", () => {
  test("4 and 6 per page; paginate fills pages in order", () => {
    expect(perPage("four_per_page")).toBe(4);
    expect(perPage("six_per_page")).toBe(6);
    const pages = paginate(Array.from({ length: 14 }, (_, i) => i), "six_per_page");
    expect(pages.map((p) => p.length)).toEqual([6, 6, 2]);
    expect(pages[2]).toEqual([12, 13]);
    expect(paginate([], "four_per_page")).toEqual([]);
  });
  test("only launch layouts are accepted", () => {
    expect(isSlipLayout("four_per_page")).toBe(true);
    expect(isSlipLayout("portrait")).toBe(false);
    expect(isSlipLayout(undefined)).toBe(false);
  });
});

describe("serial", () => {
  test("follows settings.serial_mode", () => {
    expect(slipSerial("list_order", 1, 0, 41)).toBe(41);
    expect(slipSerial("restart_1", 1, 4, 41)).toBe(5);
    expect(slipSerial("custom_start", 500, 4, 41)).toBe(504);
  });
  test("formats with digit preference", () => {
    expect(fmtSerial(7, "bn")).toBe("০০৭");
    expect(fmtSerial(1234, "en")).toBe("1234");
    expect(fmtDate("2027-01-15", "bn")).toBe("১৫/০১/২০২৭");
    expect(fmtDate(null, "en")).toBeNull();
  });
});

describe("templates", () => {
  const XSS = "<img src=x onerror=alert(1)>";
  const ctx: SlipContext = {
    digits: "bn",
    wardNo: 3,
    areaName: XSS,
    candidate: { position: "চেয়ারম্যান", name: XSS, symbolName: "মাছ", slogan: null, electionDate: null, photoUrl: null, symbolUrl: null },
    format: { ...DEFAULT_POSTER_TEXTS, line1: XSS, badge: XSS },
  };
  const voter = { serialNo: 9, name: XSS, voterNo: "1938627638252", father: XSS, mother: null, address: null };

  test("all user text is escaped, never markup, in the poster too (#8)", () => {
    const html = renderToStaticMarkup(<SlipPage layout="four_per_page" slips={[{ voter, serial: 9 }]} ctx={ctx} />);
    expect(html).not.toContain("<img src=x");
    // voter name + father + area, poster line1 + badge (split in two words) + candidate name in poster text and aria-label
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect(html).not.toMatch(/<image[^>]*onerror/);
  });

  test("every slip carries the poster; no format → voter details only", () => {
    const html = renderToStaticMarkup(<SlipPage layout="four_per_page" slips={[{ voter, serial: 1 }, { voter, serial: 2 }]} ctx={ctx} />);
    expect(html.match(/<svg/g)?.length).toBe(2);
    expect(html).toContain("চেয়ারম্যান");
    expect(html).toContain("মাছ মার্কায়");
    const none = renderToStaticMarkup(<SlipPage layout="four_per_page" slips={[{ voter, serial: 1 }]} ctx={{ ...ctx, format: null }} />);
    expect(none).not.toContain("<svg");
    expect(none).toContain("ক্রমিক ০০১");
  });

  test("poster SVG ids are unique per slip and per sheet", () => {
    const a = renderToStaticMarkup(<SlipPage page={0} layout="six_per_page" slips={[{ voter, serial: 1 }, { voter, serial: 2 }]} ctx={ctx} />);
    const b = renderToStaticMarkup(<SlipPage page={1} layout="six_per_page" slips={[{ voter, serial: 3 }]} ctx={ctx} />);
    const ids = [...(a + b).matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
    expect(new Set(ids).size).toBe(ids.length);
  });

  test("Bangla digits, serial and ward on the voter part", () => {
    const v = { ...voter, name: "মানিক", father: null, mother: "রহিমা" };
    const four = renderToStaticMarkup(<SlipPage layout="four_per_page" slips={[{ voter: v, serial: 9 }]} ctx={ctx} />);
    expect(four).toContain("ক্রমিক ০০৯");
    expect(four).toContain("১৯৩৮৬২৭৬৩৮২৫২");
    expect(four).toContain("ওয়ার্ড ০৩");
    expect(four).toContain("মাতা: রহিমা");
  });

  test("presigned image URLs are attribute-escaped", () => {
    const withImg = { ...ctx, candidate: { ...ctx.candidate!, photoUrl: 'https://s3/x?a=1&b="><script>' } };
    const html = renderToStaticMarkup(<SlipPage layout="four_per_page" slips={[{ voter, serial: 1 }]} ctx={withImg} />);
    expect(html).not.toContain('"><script>');
  });
});

describe("slipDesignSchema", () => {
  test("layout enum, optional uuids, strict", () => {
    const id = crypto.randomUUID();
    expect(slipDesignSchema.parse({ layout: "six_per_page", candidateId: id, formatId: "" })).toEqual({
      layout: "six_per_page",
      candidateId: id,
      formatId: null,
    });
    expect(slipDesignSchema.safeParse({ layout: "handbill" }).success).toBe(false);
    expect(slipDesignSchema.safeParse({ layout: "four_per_page", candidateId: "x" }).success).toBe(false);
    expect(slipDesignSchema.safeParse({ layout: "four_per_page", ownerId: "u" }).success).toBe(false);
  });
});

describe("poster image colour", () => {
  const texts = DEFAULT_POSTER_TEXTS;
  const imagesWithFilter = (html: string) => [...html.matchAll(/<image [^>]*>/g)].filter((m) => m[0].includes("filter=")).length;

  test("black & white (default) greys the photo and symbol; colour leaves them as uploaded", async () => {
    const { Poster } = await import("@/components/Poster");
    const bw = renderToStaticMarkup(<Poster texts={texts} name="ক" photoUrl="p.jpg" symbolUrl="s.jpg" uid="a" />);
    expect(imagesWithFilter(bw)).toBe(2);
    const color = renderToStaticMarkup(<Poster texts={texts} name="ক" photoUrl="p.jpg" symbolUrl="s.jpg" imageColor="color" uid="b" />);
    expect(imagesWithFilter(color)).toBe(0);
    expect(color.match(/<image /g)?.length).toBe(2);
  });

  test("slips follow the format's setting", () => {
    const ctx: SlipContext = {
      digits: "bn", wardNo: null, areaName: null,
      candidate: { position: "x", name: "ক", symbolName: null, slogan: null, electionDate: null, photoUrl: "p.jpg", symbolUrl: "s.jpg" },
      format: { ...texts, imageColor: "color" },
    };
    const voter = { serialNo: 1, name: "খ", voterNo: null, father: null, mother: null, address: null };
    const html = renderToStaticMarkup(<SlipPage layout="four_per_page" slips={[{ voter, serial: 1 }]} ctx={ctx} />);
    expect(imagesWithFilter(html)).toBe(0);
  });
});
