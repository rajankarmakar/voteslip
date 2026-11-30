// Slip layout + serial helpers and template escaping (spec §11, §15 #8).
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { paginate, perPage, isSlipLayout } from "@/lib/slips/layout";
import { fmtDate, fmtSerial, slipSerial } from "@/lib/slips/serial";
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
    candidate: { position: "চেয়ারম্যান", name: XSS, symbolName: "মাছ", slogan: XSS, electionDate: "2027-01-15", photoUrl: null, symbolUrl: null },
    format: { header1: XSS, header2: null, body1: null, body2: "ভোট দিন", body3: null, footer1: null, footer2: null },
  };
  const voter = { serialNo: 9, name: XSS, voterNo: "1938627638252", father: XSS, mother: null, address: null };

  test("all user text is escaped, never markup (#8)", () => {
    const html = renderToStaticMarkup(<SlipPage layout="four_per_page" slips={[{ voter, serial: 9 }]} ctx={ctx} />);
    expect(html).not.toContain("<img src=x");
    expect(html.split("&lt;img src=x onerror=alert(1)&gt;").length - 1).toBe(6);
  });

  test("Bangla digits, serial, ward and date; 6-up drops mother", () => {
    const v = { ...voter, name: "মানিক", father: null, mother: "রহিমা" };
    const four = renderToStaticMarkup(<SlipPage layout="four_per_page" slips={[{ voter: v, serial: 9 }]} ctx={ctx} />);
    expect(four).toContain("ক্রমিক ০০৯");
    expect(four).toContain("১৯৩৮৬২৭৬৩৮২৫২");
    expect(four).toContain("ওয়ার্ড ০৩");
    expect(four).toContain("১৫/০১/২০২৭");
    expect(four).toContain("মাতা: রহিমা");
    const six = renderToStaticMarkup(<SlipPage layout="six_per_page" slips={[{ voter: v, serial: 9 }]} ctx={ctx} />);
    expect(six).not.toContain("মাতা");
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
