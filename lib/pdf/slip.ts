// Slip PDF composition: the approved slip design (artifact R2fjGHWRua6CfDbNkMydNQ, boards
// SlipCard and Sheet) with each voter's government box copied in unchanged (lib/pdf/box-copy).
//
// Every slip of a list carries the same typed text and QR code, so the whole frame is
// drawn ONCE per file as a Form XObject and placed in each slot; only the voter box differs.
// No voter detail is ever typed, read or rendered here: the box is the government's own drawing.
//
// Units: the frame is laid out in the design's own CSS pixels (a slip is 1120 px wide), y up,
// then scaled into its cell on an A4 landscape sheet. No "server-only": used by workers/scripts.
import QRCode from "qrcode";
import {
  PDFDocument,
  PDFName,
  type PDFOperator,
  type PDFPage,
  type PDFRef,
  appendBezierCurve,
  closePath,
  concatTransformationMatrix,
  drawObject,
  fill,
  lineTo,
  moveTo,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  setDashPattern,
  setFillingGrayscaleColor,
  setLineJoin,
  setLineWidth,
  setStrokingGrayscaleColor,
  stroke,
  LineJoinStyle,
} from "pdf-lib";
import { SourcePages, drawBox, fitBox, toPointBox, type FractionBox } from "@/lib/pdf/box-copy";
import { fitLine, lineMetrics, runOperators, type ShapedRun, type TextStyle } from "@/lib/pdf/text";
import { layoutPart, slotPosition, type Part, type SlipsPerPage } from "@/lib/slips/order";
import { fmtDigits } from "@/lib/text";
import type { SLIP_DESIGNS } from "@/lib/validation/slip";

// ---------------------------------------------------------------------------------- inputs

/** What the user typed for this list (none of it comes from the voter list). */
export type SlipText = {
  line1: string;
  line2: string;
  footer: string;
  centerName: string | null;
  areaName: string | null;
  wardNo: number | null;
  digits: "bn" | "en";
};

/**
 * classic: the approved SlipCard (2 columns, 6 or 4 per page, QR + ballot box).
 * banner: 3 columns × 2 rows, 6 per page; the list's picture across the top of each slip, then
 * centre, area and ward, then the voter box. No QR code.
 */
export type SlipDesign = (typeof SLIP_DESIGNS)[number];

export type SlipSpec = {
  perPage: SlipsPerPage;
  text: SlipText;
  /** Full public URL the QR code opens (…/p/<code>), where the list's poster is shown. */
  qrUrl: string;
  /** Absent: classic (jobs asked for before the banner design existed). */
  design?: SlipDesign;
};

/** A voter's box in the source list: 1-based page and fractions of the rendered page. */
export type VoterBox = { pageNo: number; bbox: FractionBox };

// ---------------------------------------------------------------------------------- design

const INK = 0.067; // #111111
const SLIP_W = 1120;

/** SlipCard values for 6 and 4 per page (CSS px). */
const CARD = {
  6: { h: 500, gap: 4, f2: 20, fi: 19, ff: 17, fgap: 12, rw: 250, fbadge: 26, q: 6, pw: 120, ph: 150 },
  4: { h: 772, gap: 10, f2: 24, fi: 23, ff: 21, fgap: 16, rw: 300, fbadge: 30, q: 8, pw: 180, ph: 240 },
} as const;

const BORDER = 2;
const PAD_X = 18;
const PAD_Y = 16;
const COL_GAP = 18;

/** Sheet board: A4 landscape, 2 columns, cells 408 px wide with 12 px gaps on an 860 px page. */
export const A4_LANDSCAPE = { w: 841.89, h: 595.28 } as const;
const PAGE_PX = A4_LANDSCAPE.w / 860;
const CELL_W = 408 * PAGE_PX;
const CELL_GAP = 12 * PAGE_PX;
/** Points per design px on paper (a 6-per slip ≈ 143 × 64 mm). */
export const SLIP_SCALE = CELL_W / SLIP_W;

const LABELS = { center: "কেন্দ্রের নাম: ", area: "ভোটার এলাকা: ", ward: "ওয়ার্ড: ", badge: "ভোটার স্লিপ" } as const;

type Rect = { x: number; y: number; w: number; h: number };

/** Where things sit in one frame (design px, y up from the frame's bottom-left). */
export type FrameLayout = { w: number; h: number; voterArea: Rect };

// ---------------------------------------------------------------------------------- drawing helpers

const fillGray = (g: number) => setFillingGrayscaleColor(g);

function rectFill(r: Rect, gray: number): PDFOperator[] {
  return [fillGray(gray), rectangle(r.x, r.y, r.w, r.h), fill()];
}

/** CSS border of width `bw` drawn inside the box `r`. */
function border(r: Rect, bw: number, dash?: number[]): PDFOperator[] {
  return [
    pushGraphicsState(),
    setStrokingGrayscaleColor(INK),
    setLineWidth(bw),
    setLineJoin(LineJoinStyle.Miter),
    ...(dash ? [setDashPattern(dash, 0)] : []),
    rectangle(r.x + bw / 2, r.y + bw / 2, r.w - bw, r.h - bw),
    stroke(),
    popGraphicsState(),
  ];
}

function roundedRect(r: Rect, rad: number): PDFOperator[] {
  const k = 0.5523 * rad;
  const { x, y, w, h } = r;
  return [
    moveTo(x + rad, y),
    lineTo(x + w - rad, y),
    appendBezierCurve(x + w - rad + k, y, x + w, y + rad - k, x + w, y + rad),
    lineTo(x + w, y + h - rad),
    appendBezierCurve(x + w, y + h - rad + k, x + w - rad + k, y + h, x + w - rad, y + h),
    lineTo(x + rad, y + h),
    appendBezierCurve(x + rad - k, y + h, x, y + h - rad + k, x, y + h - rad),
    lineTo(x, y + rad),
    appendBezierCurve(x, y + rad - k, x + rad - k, y, x + rad, y),
    closePath(),
  ];
}

type Line = { run: ShapedRun; size: number; width: number };

function line(text: string, style: TextStyle, maxWidth: number): Line {
  const { run, size } = fitLine(text, style, maxWidth);
  return { run, size, width: (run.advance * size) / run.upem };
}

/**
 * Baseline of a CSS line box: `top` is the box's top edge (y up, so the box spans
 * top - lh … top), half-leading split as browsers do.
 */
function baseline(style: TextStyle, top: number, lineHeight: number, size = style.size): number {
  const m = lineMetrics(style.family, style.weight);
  const half = (lineHeight - (m.ascent + m.descent) * size) / 2;
  return top - half - m.ascent * size;
}

function text(l: Line, x: number, y: number, gray = INK): PDFOperator[] {
  return [fillGray(gray), ...runOperators(l.run, x, y, l.size)];
}

/** QR code as filled squares (vector), `side` px square including no quiet zone. */
function qrOperators(url: string, x: number, y: number, side: number): PDFOperator[] {
  const qr = QRCode.create(url, { errorCorrectionLevel: "M" });
  const n = qr.modules.size;
  const m = side / n;
  const ops: PDFOperator[] = [fillGray(0)];
  for (let r = 0; r < n; r++) {
    // Merge each row's dark runs into one rectangle: smaller files, no hairline seams.
    let c = 0;
    while (c < n) {
      if (!qr.modules.get(r, c)) {
        c++;
        continue;
      }
      const start = c;
      while (c < n && qr.modules.get(r, c)) c++;
      ops.push(rectangle(x + start * m, y + side - (r + 1) * m, (c - start) * m, m));
    }
  }
  ops.push(fill());
  return ops;
}

/** Ballot-box picture under the QR code: a box, its slot and a paper going in. The poster is never printed. */
function ballotBox(area: Rect): PDFOperator[] {
  const s = Math.min(area.w, area.h * 0.8) * 0.8;
  const cx = area.x + area.w / 2;
  const by = area.y + (area.h - s * 1.05) / 2; // box bottom
  const bw = s;
  const bh = s * 0.62;
  const lw = Math.max(2, s * 0.035);
  const left = cx - bw / 2;
  const paperW = bw * 0.5;
  const paperH = s * 0.5;
  const px = cx - paperW / 2;
  const py = by + bh - paperH * 0.35;
  return [
    pushGraphicsState(),
    setLineWidth(lw),
    setLineJoin(LineJoinStyle.Round),
    setStrokingGrayscaleColor(INK),
    // paper (behind the lid), with a tick
    fillGray(1),
    rectangle(px, py, paperW, paperH),
    fill(),
    rectangle(px, py, paperW, paperH),
    stroke(),
    moveTo(px + paperW * 0.25, py + paperH * 0.55),
    lineTo(px + paperW * 0.45, py + paperH * 0.38),
    lineTo(px + paperW * 0.78, py + paperH * 0.8),
    stroke(),
    // box body
    fillGray(0.88),
    rectangle(left, by, bw, bh),
    fill(),
    rectangle(left, by, bw, bh),
    stroke(),
    // lid with the slot
    fillGray(0.7),
    rectangle(left - bw * 0.04, by + bh, bw * 1.08, bh * 0.16),
    fill(),
    rectangle(left - bw * 0.04, by + bh, bw * 1.08, bh * 0.16),
    stroke(),
    fillGray(INK),
    rectangle(cx - paperW * 0.62, by + bh + bh * 0.05, paperW * 1.24, bh * 0.06),
    fill(),
    popGraphicsState(),
  ];
}

// ---------------------------------------------------------------------------------- frame

type FrameDraw = { ops: PDFOperator[]; layout: FrameLayout };

/** Everything on a slip except the voter box, in design px (y up). Pure layout + operators. */
export function frameOperators(spec: SlipSpec): FrameDraw {
  const c = CARD[spec.perPage];
  const t = spec.text;
  const W = SLIP_W;
  const H = c.h;
  const ops: PDFOperator[] = [];
  ops.push(...rectFill({ x: 0, y: 0, w: W, h: H }, 1), ...border({ x: 0, y: 0, w: W, h: H }, BORDER));

  const innerTop = H - BORDER - PAD_Y;
  const innerBottom = BORDER + PAD_Y;
  const lx = BORDER + PAD_X;
  const lw = W - 2 * (BORDER + PAD_X) - COL_GAP - c.rw;
  const rx = lx + lw + COL_GAP;

  // ---- left column, top to bottom
  let top = innerTop;
  const l1Style: TextStyle = { family: "serif", weight: 900, size: 30 };
  if (t.line1) {
    const l1 = line(t.line1, l1Style, lw);
    ops.push(...text(l1, lx + (lw - l1.width) / 2, baseline(l1Style, top, 30 * 1.2, l1.size)));
  }
  top -= 30 * 1.2 + c.gap;

  const l2Style: TextStyle = { family: "sans", weight: 700, size: c.f2 };
  if (t.line2) {
    const l2 = line(t.line2, l2Style, lw);
    ops.push(...text(l2, lx + (lw - l2.width) / 2, baseline(l2Style, top, c.f2 * 1.3, l2.size)));
  }
  top -= c.f2 * 1.3 + 3; // padding-bottom 3
  ops.push(...rectFill({ x: lx, y: top - 3, w: lw, h: 3 }, INK)); // border-bottom 3
  top -= 3 + c.gap;

  const info: TextStyle = { family: "sans", weight: 400, size: c.fi };
  const infoLh = c.fi * 1.4;
  const center = line(LABELS.center + (t.centerName ?? ""), info, lw);
  ops.push(...text(center, lx, baseline(info, top, infoLh, center.size)));
  top -= infoLh + c.gap;

  const wardText = LABELS.ward + (t.wardNo ? fmtDigits(String(t.wardNo).padStart(2, "0"), t.digits) : "");
  const ward = line(wardText, info, lw);
  const rowRight = lx + lw - 40; // padding-right 40
  const area = line(LABELS.area + (t.areaName ?? ""), info, rowRight - lx - ward.width - 16);
  const rowBase = baseline(info, top, infoLh);
  ops.push(...text(area, lx, rowBase), ...text(ward, rowRight - ward.width, rowBase));
  top -= infoLh + c.gap;

  const fStyle: TextStyle = { family: "sans", weight: 400, size: c.ff };
  const footerLh = c.ff * 1.3;
  const footerTop = innerBottom + footerLh;
  if (t.footer) {
    const f = line(t.footer, fStyle, lw);
    ops.push(...text(f, lx + (lw - f.width) / 2, baseline(fStyle, footerTop, footerLh, f.size)));
  }

  // The voter box area: no frame of our own. The government box is copied in unchanged and
  // keeps its own border, so a second frame here would double it.
  const voterArea: Rect = { x: lx, y: footerTop + c.fgap, w: lw, h: top - (footerTop + c.fgap) };

  // ---- right column: badge, then the QR + ballot-box panel
  const badgeStyle: TextStyle = { family: "serif", weight: 900, size: c.fbadge };
  const badgeH = c.fbadge * 1.3 + 8;
  const badgeRect: Rect = { x: rx, y: innerTop - badgeH, w: c.rw, h: badgeH };
  ops.push(fillGray(INK), ...roundedRect(badgeRect, 8), fill());
  const badge = line(LABELS.badge, badgeStyle, c.rw - 16);
  ops.push(...text(badge, rx + (c.rw - badge.width) / 2, baseline(badgeStyle, innerTop - 4, c.fbadge * 1.3, badge.size), 1));

  const panel: Rect = { x: rx, y: innerBottom, w: c.rw, h: badgeRect.y - 8 - innerBottom };
  ops.push(...border(panel, 3));
  const qrSide = 21 * c.q; // the design's QR block, padding 6 kept white around it
  const qrBlock = qrSide + 12;
  const innerH = panel.h - 6 - 16;
  const space = Math.max(8, (innerH - qrBlock - c.ph) / 3); // justify-content: space-evenly
  const panelTop = panel.y + panel.h - 3 - 8;
  const qrY = panelTop - space - qrBlock;
  ops.push(...qrOperators(spec.qrUrl, rx + (c.rw - qrSide) / 2, qrY + 6, qrSide));

  const art: Rect = { x: rx + (c.rw - c.pw) / 2, y: qrY - space - c.ph, w: c.pw, h: c.ph };
  ops.push(...ballotBox(art));

  return { ops, layout: { w: W, h: H, voterArea } };
}

// ---------------------------------------------------------------------------------- banner design

// Laid out in tenths of a millimetre (y up): a slip is 88 × 97 mm, 3 columns × 2 rows on A4
// landscape with 8 mm between columns and 6 mm between rows (the user's sample sheet).
export const BANNER = {
  w: 880,
  h: 970,
  colGap: 80,
  rowGap: 60,
  cols: 3,
  rows: 2,
  border: 4,
  inset: 18,
  bannerH: 430,
  info: 34,
} as const;
/** Points per layout unit (0.1 mm). */
export const BANNER_SCALE = 72 / 254;

type BannerDraw = { ops: PDFOperator[]; layout: FrameLayout & { banner: Rect } };

/**
 * Everything on a banner slip except the voter box. With `picture`, the picture fills the
 * banner (drawn by the caller as `VsPic`, whole and centred, never cropped or stretched);
 * without one, the two header lines and the footer stand there as text.
 */
export function bannerFrameOperators(spec: SlipSpec, picture: { w: number; h: number } | null): BannerDraw {
  const B = BANNER;
  const t = spec.text;
  const ops: PDFOperator[] = [];
  ops.push(...rectFill({ x: 0, y: 0, w: B.w, h: B.h }, 1), ...border({ x: 0, y: 0, w: B.w, h: B.h }, B.border));

  const ix = B.inset;
  const iw = B.w - 2 * B.inset;
  const banner: Rect = { x: ix, y: B.h - B.inset - B.bannerH, w: iw, h: B.bannerH };
  if (picture) {
    const k = Math.min(banner.w / picture.w, banner.h / picture.h);
    const w = picture.w * k;
    const h = picture.h * k;
    ops.push(
      pushGraphicsState(),
      concatTransformationMatrix(w, 0, 0, h, banner.x + (banner.w - w) / 2, banner.y + (banner.h - h) / 2),
      drawObject("VsPic"),
      popGraphicsState(),
    );
  } else {
    const l1Style: TextStyle = { family: "serif", weight: 900, size: 62 };
    const l2Style: TextStyle = { family: "sans", weight: 700, size: 46 };
    const fStyle: TextStyle = { family: "sans", weight: 500, size: 36 };
    const rows = [
      { s: t.line1, st: l1Style, lh: 62 * 1.3 },
      { s: t.line2, st: l2Style, lh: 46 * 1.35 },
      { s: t.footer, st: fStyle, lh: 36 * 1.4 },
    ].filter((r) => r.s);
    const gap = 16;
    const total = rows.reduce((a, r) => a + r.lh, 0) + gap * Math.max(0, rows.length - 1);
    let top = banner.y + (banner.h + total) / 2;
    for (const r of rows) {
      const l = line(r.s, r.st, iw - 20);
      ops.push(...text(l, ix + (iw - l.width) / 2, baseline(r.st, top, r.lh, l.size)));
      top -= r.lh + gap;
    }
  }

  // rule under the banner
  let top = banner.y - 10;
  ops.push(...rectFill({ x: B.border, y: top - 4, w: B.w - 2 * B.border, h: 4 }, INK));
  top -= 4 + 8;

  const info: TextStyle = { family: "sans", weight: 500, size: B.info };
  const lh = B.info * 1.4;
  const center = line(LABELS.center + (t.centerName ?? ""), info, iw);
  ops.push(...text(center, ix, baseline(info, top, lh, center.size)));
  top -= lh;

  const wardText = LABELS.ward + (t.wardNo ? fmtDigits(String(t.wardNo).padStart(2, "0"), t.digits) : "");
  const ward = line(wardText, info, iw / 2);
  const area = line(LABELS.area + (t.areaName ?? ""), info, iw - ward.width - 40);
  const rowBase = baseline(info, top, lh);
  ops.push(...text(area, ix, rowBase), ...text(ward, ix + iw - ward.width, rowBase));
  // a short upright before the ward, as on the sample
  ops.push(...rectFill({ x: ix + iw - ward.width - 16, y: top - lh + 6, w: 3, h: lh - 12 }, INK));
  top -= lh + 6;
  ops.push(...rectFill({ x: B.border, y: top - 3, w: B.w - 2 * B.border, h: 3 }, INK));
  top -= 3 + 12;

  // The voter box: copied in unchanged, keeping its own border (no frame of ours).
  const voterArea: Rect = { x: ix, y: B.inset, w: iw, h: top - B.inset };
  return { ops, layout: { w: B.w, h: B.h, voterArea, banner } };
}

/** Lower-left corner (points) of a banner slot; slots run down each column (lib/slips/order). */
export function bannerCellOrigin(slot: number): { x: number; y: number; scale: number } {
  const B = BANNER;
  const k = BANNER_SCALE;
  const usedW = (B.cols * B.w + (B.cols - 1) * B.colGap) * k;
  const usedH = (B.rows * B.h + (B.rows - 1) * B.rowGap) * k;
  const mx = (A4_LANDSCAPE.w - usedW) / 2;
  const my = (A4_LANDSCAPE.h - usedH) / 2;
  const { col, row } = slotPosition(6, slot, B.rows);
  return {
    x: mx + col * (B.w + B.colGap) * k,
    y: A4_LANDSCAPE.h - my - (row + 1) * B.h * k - row * B.rowGap * k,
    scale: k,
  };
}

/** JPEG or PNG, from the first bytes; null when it is neither. */
export function pictureKind(bytes: Uint8Array): "jpg" | "png" | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpg";
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "png";
  return null;
}

// ---------------------------------------------------------------------------------- sheets

/** Cell origins (points) on an A4 landscape sheet, slot order as lib/slips/order. */
export function cellOrigin(perPage: SlipsPerPage, slot: number): { x: number; y: number; scale: number } {
  const rows = perPage / 2;
  const slipH = CARD[perPage].h * SLIP_SCALE;
  const usedW = 2 * CELL_W + CELL_GAP;
  const usedH = rows * slipH + (rows - 1) * CELL_GAP;
  const mx = (A4_LANDSCAPE.w - usedW) / 2;
  const my = (A4_LANDSCAPE.h - usedH) / 2;
  const { col, row } = slotPosition(perPage, slot);
  return {
    x: mx + col * (CELL_W + CELL_GAP),
    y: A4_LANDSCAPE.h - my - (row + 1) * slipH - row * CELL_GAP,
    scale: SLIP_SCALE,
  };
}

const frameNames = new WeakMap<PDFPage, PDFName>();

function placeFrame(page: PDFPage, frame: PDFRef, at: { x: number; y: number; scale: number }) {
  let name = frameNames.get(page);
  if (!name) frameNames.set(page, (name = page.node.newXObject("VsFrame", frame)));
  page.pushOperators(
    pushGraphicsState(),
    concatTransformationMatrix(at.scale, 0, 0, at.scale, at.x, at.y),
    drawObject(name),
    popGraphicsState(),
  );
}

/**
 * One part of a list as a PDF: its sheets in cut-and-stack order (lib/slips/order), each slot
 * the frame plus that voter's government box. `voters` is the whole list in serial order.
 * `picture` (JPEG or PNG bytes) is the banner design's picture; the classic design ignores it.
 * Throws if a voter's box cannot be placed (the list is then not printed).
 */
export async function composePart(
  source: Uint8Array,
  voters: VoterBox[],
  spec: SlipSpec,
  part: Part,
  picture: Uint8Array | null = null,
): Promise<Uint8Array> {
  const out = await PDFDocument.create({ updateMetadata: false });
  out.setProducer("voteslip");
  out.setCreator("voteslip");

  const banner = spec.design === "banner";
  if (banner && spec.perPage !== 6) throw new Error("the banner design is 6 per page");
  let frameDraw: { ops: PDFOperator[]; layout: FrameLayout };
  let resources: { XObject?: { VsPic: PDFRef } } = {};
  if (banner) {
    let pic: { w: number; h: number } | null = null;
    if (picture) {
      const kind = pictureKind(picture);
      if (!kind) throw new Error("the picture is not a JPEG or PNG");
      const img = kind === "jpg" ? await out.embedJpg(picture) : await out.embedPng(picture);
      pic = { w: img.width, h: img.height };
      resources = { XObject: { VsPic: img.ref } };
    }
    frameDraw = bannerFrameOperators(spec, pic);
  } else {
    frameDraw = frameOperators(spec);
  }
  const frameStream = out.context.formXObject(frameDraw.ops, {
    BBox: [0, 0, frameDraw.layout.w, frameDraw.layout.h],
    Resources: resources,
  });
  const frame = out.context.register(frameStream);

  const src = await SourcePages.load(out, source);
  const area = frameDraw.layout.voterArea;
  for (const sheet of layoutPart(part, spec.perPage)) {
    const page = out.addPage([A4_LANDSCAPE.w, A4_LANDSCAPE.h]);
    for (let slot = 0; slot < sheet.length; slot++) {
      const i = sheet[slot];
      if (i === null) continue; // empty slot after the last voter: left blank
      const v = voters[i];
      if (!v) throw new Error(`no voter at index ${i}`);
      const at = banner ? bannerCellOrigin(slot) : cellOrigin(spec.perPage, slot);
      placeFrame(page, frame, at);
      const srcPage = src.page(v.pageNo - 1);
      const box = toPointBox(srcPage, v.bbox);
      const target = { x: at.x + area.x * at.scale, y: at.y + area.y * at.scale, w: area.w * at.scale, h: area.h * at.scale };
      drawBox(page, await src.embedded(v.pageNo - 1), box, fitBox(box, target));
    }
  }
  return out.save({ useObjectStreams: true });
}
