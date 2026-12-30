// Slip PDF composition: the approved slip design (artifact R2fjGHWRua6CfDbNkMydNQ, boards
// SlipCard and Sheet) with each voter's government box copied in unchanged (lib/pdf/box-copy).
//
// Every slip of a list carries the same typed text and QR code, so the whole frame is
// drawn ONCE per file as a Form XObject and placed in each slot; only the voter box differs.
// No voter detail is ever typed, read or rendered here: the box is the government's own drawing.
//
// Units: the frame is laid out in the design's own CSS pixels (a slip is 1120 px wide), y up,
// then scaled into its cell on an A4 sheet, landscape or portrait (lib/slips/classic-layout).
// No "server-only": used by workers/scripts.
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
import { A4_LANDSCAPE, A4_PORTRAIT, a4, legacyOrientation, type Orientation } from "@/lib/slips/sheet";
import { SLIP_SCALE, SLIP_W, classicCellOrigin } from "@/lib/slips/classic-layout";
import { fmtDigits } from "@/lib/text";
import { BANNER, BANNERS, bannerLayout, bannerSlotTopLeft, bannerSpec, type Box } from "@/lib/slips/banner-layout";
import { DEFAULT_STYLES, baseOf, resolveStyles, styleLayout, type FieldStyle, type TextStyles } from "@/lib/slips/text-style";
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
 * classic: the approved SlipCard (6 or 4 per page, QR + ballot box): 2 columns on A4 landscape,
 * 1 column on portrait.
 * banner: 6 or 4 per page on A4 either way up (lib/slips/banner-layout); the list's picture
 * across the top of each slip, then centre, area and ward, then the voter box. No QR code.
 */
export type SlipDesign = (typeof SLIP_DESIGNS)[number];

export type SlipSpec = {
  perPage: SlipsPerPage;
  text: SlipText;
  /** Full public URL the QR code opens (…/p/<code>), where the list's poster is shown. */
  qrUrl: string;
  /** Absent: classic (jobs asked for before the banner design existed). */
  design?: SlipDesign;
  /** Absent: the design's old fixed orientation (lib/slips/sheet legacyOrientation). */
  orientation?: Orientation;
  /** Sizes and weights changed from the layout's defaults (lib/slips/text-style); absent = defaults. */
  style?: Partial<TextStyles>;
};

/** Each typed line's size and weight for a spec. */
const stylesOf = (spec: SlipSpec): TextStyles => {
  const layout = styleLayout(spec.design, spec.perPage, orientationOf(spec));
  return resolveStyles(spec.style ? { [layout]: spec.style } : null, layout);
};

/** Today's sizes for a spec's layout. */
const defaultsOf = (spec: SlipSpec): TextStyles => DEFAULT_STYLES[baseOf(styleLayout(spec.design, spec.perPage, orientationOf(spec)))];

/** A typed line's style; `def` lets a bigger size shrink to fit as far as the default would. */
const kp = (s: FieldStyle, def: FieldStyle): TextStyle => ({ family: "kalpurush", weight: s.weight, size: s.size, base: def.size });

/** The sheet's orientation for a spec. */
export const orientationOf = (spec: SlipSpec): Orientation => spec.orientation ?? legacyOrientation(spec.design, spec.perPage);

/** A voter's box in the source list: 1-based page and fractions of the rendered page. */
export type VoterBox = { pageNo: number; bbox: FractionBox };

// ---------------------------------------------------------------------------------- design

const INK = 0.067; // #111111

/** SlipCard values for 6 and 4 per page (CSS px). */
const CARD = {
  6: { h: 500, gap: 4, f2: 20, fi: 19, ff: 17, fgap: 12, rw: 250, fbadge: 26, q: 6, pw: 120, ph: 150 },
  4: { h: 772, gap: 10, f2: 24, fi: 23, ff: 21, fgap: 16, rw: 300, fbadge: 30, q: 8, pw: 180, ph: 240 },
} as const;

const BORDER = 2;
const PAD_X = 18;
const PAD_Y = 16;
const COL_GAP = 18;

// The sheet (where each slip sits): lib/slips/classic-layout.
export { A4_LANDSCAPE, A4_PORTRAIT, SLIP_SCALE };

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
  const glyphs = runOperators(l.run, x, y, l.size);
  // Drawn bold strokes each glyph: in its own colour, kept inside this text's graphics state.
  if (l.run.stroke > 0) return [pushGraphicsState(), fillGray(gray), setStrokingGrayscaleColor(gray), ...glyphs, popGraphicsState()];
  return [fillGray(gray), ...glyphs];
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
  const st = stylesOf(spec);
  const def = defaultsOf(spec);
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
  const l1Style = kp(st.line1, def.line1);
  const l1Lh = l1Style.size * 1.2;
  if (t.line1) {
    const l1 = line(t.line1, l1Style, lw);
    ops.push(...text(l1, lx + (lw - l1.width) / 2, baseline(l1Style, top, l1Lh, l1.size)));
  }
  top -= l1Lh + c.gap;

  const l2Style = kp(st.line2, def.line2);
  const l2Lh = l2Style.size * 1.3;
  if (t.line2) {
    const l2 = line(t.line2, l2Style, lw);
    ops.push(...text(l2, lx + (lw - l2.width) / 2, baseline(l2Style, top, l2Lh, l2.size)));
  }
  top -= l2Lh + 3; // padding-bottom 3
  ops.push(...rectFill({ x: lx, y: top - 3, w: lw, h: 3 }, INK)); // border-bottom 3
  top -= 3 + c.gap;

  const centerStyle = kp(st.center, def.center);
  const centerLh = centerStyle.size * 1.4;
  const center = line(LABELS.center + (t.centerName ?? ""), centerStyle, lw);
  ops.push(...text(center, lx, baseline(centerStyle, top, centerLh, center.size)));
  top -= centerLh + c.gap;

  // area and ward share one row and one baseline: the larger of the two sets its height
  const areaStyle = kp(st.area, def.area);
  const wardStyle = kp(st.ward, def.ward);
  const rowStyle = areaStyle.size >= wardStyle.size ? areaStyle : wardStyle;
  const rowLh = rowStyle.size * 1.4;
  const wardText = LABELS.ward + (t.wardNo ? fmtDigits(String(t.wardNo).padStart(2, "0"), t.digits) : "");
  const ward = line(wardText, wardStyle, lw);
  const rowRight = lx + lw - 40; // padding-right 40
  const area = line(LABELS.area + (t.areaName ?? ""), areaStyle, rowRight - lx - ward.width - 16);
  const rowBase = baseline(rowStyle, top, rowLh);
  ops.push(...text(area, lx, rowBase), ...text(ward, rowRight - ward.width, rowBase));
  top -= rowLh + c.gap;

  const fStyle = kp(st.footer, def.footer);
  const footerLh = fStyle.size * 1.3;
  const footerTop = innerBottom + footerLh;
  if (t.footer) {
    const f = line(t.footer, fStyle, lw);
    ops.push(...text(f, lx + (lw - f.width) / 2, baseline(fStyle, footerTop, footerLh, f.size)));
  }

  // The voter box area: no frame of our own. The government box is copied in unchanged and
  // keeps its own border, so a second frame here would double it.
  const voterArea: Rect = { x: lx, y: footerTop + c.fgap, w: lw, h: top - (footerTop + c.fgap) };

  // ---- right column: badge, then the QR + ballot-box panel
  const badgeStyle: TextStyle = { family: "kalpurush", weight: 900, size: c.fbadge };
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

// Layout: lib/slips/banner-layout (shared with the on-screen preview), y down; flipped here.
export { BANNER, BANNERS };
/** Points per layout unit (0.1 mm). */
export const BANNER_SCALE = 72 / 254;

type BannerDraw = { ops: PDFOperator[]; layout: FrameLayout };

/**
 * Everything on a banner slip except the voter box. With `picture`, the picture (drawn by the
 * caller as `VsPic`) spans the full width, whole, never cropped or stretched; without one, the
 * two header lines and the footer stand in the banner as text.
 */
export function bannerFrameOperators(spec: SlipSpec, picture: { w: number; h: number } | null): BannerDraw {
  const o = orientationOf(spec);
  const B = bannerSpec(spec.perPage, o);
  const t = spec.text;
  const st = stylesOf(spec);
  const def = defaultsOf(spec);
  const L = bannerLayout(picture, spec.perPage, o);
  const up = (r: Box): Rect => ({ x: r.x, y: B.h - r.y - r.h, w: r.w, h: r.h });
  const ops: PDFOperator[] = [];
  ops.push(...rectFill({ x: 0, y: 0, w: B.w, h: B.h }, 1));

  if (L.picture) {
    const p = up(L.picture);
    ops.push(pushGraphicsState(), concatTransformationMatrix(p.w, 0, 0, p.h, p.x, p.y), drawObject("VsPic"), popGraphicsState());
  } else {
    const banner = up(L.banner);
    const l1Style = kp(st.line1, def.line1);
    const l2Style = kp(st.line2, def.line2);
    const fStyle = kp(st.footer, def.footer);
    const rows = [
      { s: t.line1, st: l1Style, lh: l1Style.size * 1.3 },
      { s: t.line2, st: l2Style, lh: l2Style.size * 1.35 },
      { s: t.footer, st: fStyle, lh: fStyle.size * 1.4 },
    ].filter((r) => r.s);
    const gap = 16;
    const total = rows.reduce((a, r) => a + r.lh, 0) + gap * Math.max(0, rows.length - 1);
    let top = banner.y + (banner.h + total) / 2;
    for (const r of rows) {
      const l = line(r.s, r.st, banner.w - 20);
      ops.push(...text(l, banner.x + (banner.w - l.width) / 2, baseline(r.st, top, r.lh, l.size)));
      top -= r.lh + gap;
    }
  }
  // the border goes over the picture's edges, so the picture meets it with no white seam
  ops.push(...border({ x: 0, y: 0, w: B.w, h: B.h }, B.border));
  ops.push(...rectFill(up(L.rule), INK));

  const ix = B.inset;
  const iw = B.w - 2 * B.inset;
  // centre, area and ward sit in fixed rows B.infoLh tall (SIZE_LIMITS keeps them inside)
  const centerStyle = kp(st.center, def.center);
  const center = line(LABELS.center + (t.centerName ?? ""), centerStyle, iw);
  ops.push(...text(center, ix, baseline(centerStyle, B.h - L.row1, B.infoLh, center.size)));

  const areaStyle = kp(st.area, def.area);
  const wardStyle = kp(st.ward, def.ward);
  const rowStyle = areaStyle.size >= wardStyle.size ? areaStyle : wardStyle;
  const wardText = LABELS.ward + (t.wardNo ? fmtDigits(String(t.wardNo).padStart(2, "0"), t.digits) : "");
  const ward = line(wardText, wardStyle, iw / 2);
  const area = line(LABELS.area + (t.areaName ?? ""), areaStyle, iw - ward.width - 50);
  const rowBase = baseline(rowStyle, B.h - L.row2, B.infoLh);
  ops.push(...text(area, ix, rowBase), ...text(ward, ix + iw - ward.width, rowBase));
  // the heavy upright before the ward, as on the sample
  ops.push(...rectFill({ x: ix + iw - ward.width - 14 - B.bar, y: B.h - L.row2 - B.infoLh + 4, w: B.bar, h: B.infoLh - 6 }, INK));

  // The voter box: copied in unchanged, keeping its own border (no frame of ours).
  return { ops, layout: { w: B.w, h: B.h, voterArea: up(L.voter) } };
}

/** Lower-left corner (points) of a banner slot; slots run down each column (lib/slips/order). */
export function bannerCellOrigin(
  slot: number,
  perPage: SlipsPerPage = 6,
  orientation: Orientation = legacyOrientation("banner", perPage),
): { x: number; y: number; scale: number } {
  const B = bannerSpec(perPage, orientation);
  slotPosition(perPage, slot, B.rows); // validates the slot
  const k = BANNER_SCALE;
  const tl = bannerSlotTopLeft(slot, perPage, orientation);
  return { x: tl.x * k, y: a4(orientation).h - (tl.y + B.h) * k, scale: k };
}

/** JPEG or PNG, from the first bytes; null when it is neither. */
export function pictureKind(bytes: Uint8Array): "jpg" | "png" | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpg";
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "png";
  return null;
}

// ---------------------------------------------------------------------------------- sheets

/** A classic slot's lower-left corner (points), slot order as lib/slips/order. */
export function cellOrigin(perPage: SlipsPerPage, slot: number, orientation: Orientation = "landscape"): { x: number; y: number; scale: number } {
  return classicCellOrigin(perPage, slot, orientation);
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
  const orientation = orientationOf(spec);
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
    const size = a4(orientation);
    const page = out.addPage([size.w, size.h]);
    for (let slot = 0; slot < sheet.length; slot++) {
      const i = sheet[slot];
      if (i === null) continue; // empty slot after the last voter: left blank
      const v = voters[i];
      if (!v) throw new Error(`no voter at index ${i}`);
      const at = banner ? bannerCellOrigin(slot, spec.perPage, orientation) : cellOrigin(spec.perPage, slot, orientation);
      placeFrame(page, frame, at);
      const srcPage = src.page(v.pageNo - 1);
      const box = toPointBox(srcPage, v.bbox);
      const target = { x: at.x + area.x * at.scale, y: at.y + area.y * at.scale, w: area.w * at.scale, h: area.h * at.scale };
      drawBox(page, await src.embedded(v.pageNo - 1), box, fitBox(box, target));
    }
  }
  return out.save({ useObjectStreams: true });
}
