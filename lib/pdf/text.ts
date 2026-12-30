// Typed slip text (headers, centre, area, footer…) drawn as vector glyph outlines.
//
// pdf-lib cannot shape Bangla: conjuncts, reph and vowel signs need OpenType shaping (GSUB/GPOS).
// HarfBuzz shapes the text, and each glyph's outline is written into the PDF as a filled path,
// so the print looks exactly like the font, needs no embedded font and cannot be re-flowed.
// Only text the user typed goes through here, never voter data (that is copied as boxes).
//
// Slips print in Kalpurush (close to the SutonnyMJ look). It has one weight, so bold is drawn:
// each glyph is filled AND stroked in the same colour, the stroke width growing with the weight.
// The Noto families stay for scripts and tests.
//
// No "server-only": also used by scripts and tests. Fonts: assets/fonts (all SIL OFL, see OFL.txt).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as hb from "harfbuzzjs";
import { boldStroke, BOLD_STROKE_EM } from "@/lib/slips/text-style";
import {
  appendBezierCurve,
  appendQuadraticCurve,
  closePath,
  fill,
  fillAndStroke,
  LineJoinStyle,
  lineTo,
  moveTo,
  popGraphicsState,
  pushGraphicsState,
  setLineJoin,
  setLineWidth,
  type PDFOperator,
} from "pdf-lib";

export type FontFamily = "kalpurush" | "sans" | "serif";

const FILES: Record<FontFamily, string> = {
  kalpurush: "kalpurush.ttf",
  sans: "NotoSansBengali.ttf",
  serif: "NotoSerifBengali.ttf",
};

export { BOLD_STROKE_EM };

const fontDir = () => process.env.SLIP_FONT_DIR ?? join(process.cwd(), "assets", "fonts");

type Cmd = { type: string; values: number[] };

/** One shaped run, in font units (upem) at size 1 em = upem. */
export type ShapedRun = {
  upem: number;
  /** Advance width in font units (drawn-bold stroke included). */
  advance: number;
  /** Drawn-bold stroke width in font units; 0 when the font has the weight itself. */
  stroke: number;
  glyphs: { cmds: Cmd[]; x: number; y: number }[];
};

class FontInstance {
  private paths = new Map<number, Cmd[]>();
  constructor(
    readonly font: hb.Font,
    readonly upem: number,
    /** Drawn-bold stroke width in font units (static fonts only). */
    readonly stroke: number,
  ) {}

  path(gid: number): Cmd[] {
    let p = this.paths.get(gid);
    if (!p) this.paths.set(gid, (p = this.font.glyphToJson(gid) as Cmd[]));
    return p;
  }
}

const faces = new Map<FontFamily, hb.Face>();
const instances = new Map<string, FontInstance>();

function instance(family: FontFamily, weight: number): FontInstance {
  const key = `${family}:${weight}`;
  let inst = instances.get(key);
  if (inst) return inst;
  let face = faces.get(family);
  if (!face) {
    const bytes = readFileSync(join(fontDir(), FILES[family]));
    face = new hb.Face(new hb.Blob(new Uint8Array(bytes)));
    faces.set(family, face);
  }
  const font = new hb.Font(face);
  const variable = "wght" in face.getAxisInfos();
  if (variable) font.setVariations([new hb.Variation("wght", weight)]);
  const stroke = variable ? 0 : boldStroke(face.upem, weight);
  inst = new FontInstance(font, face.upem, stroke);
  instances.set(key, inst);
  return inst;
}

/** Shape `text` (one line) with HarfBuzz: Bangla clusters, marks and ligatures resolved. */
export function shape(text: string, family: FontFamily, weight: number): ShapedRun {
  const inst = instance(family, weight);
  const buf = new hb.Buffer(); // freed by harfbuzzjs when collected
  {
    buf.addText(text);
    buf.guessSegmentProperties();
    hb.shape(inst.font, buf);
    const infos = buf.getGlyphInfos();
    const pos = buf.getGlyphPositions();
    // A stroke spills half its width past the outline: start that far in, and count both ends.
    const half = inst.stroke / 2;
    let pen = 0;
    const glyphs: ShapedRun["glyphs"] = [];
    for (let i = 0; i < infos.length; i++) {
      glyphs.push({ cmds: inst.path(infos[i].codepoint), x: half + pen + pos[i].xOffset, y: pos[i].yOffset });
      pen += pos[i].xAdvance;
    }
    return { upem: inst.upem, advance: pen + inst.stroke, stroke: inst.stroke, glyphs };
  }
}

/** Width of `text` at `size` (output units per em). */
export function measure(text: string, family: FontFamily, weight: number, size: number): number {
  const run = shape(text, family, weight);
  return (run.advance * size) / run.upem;
}

/**
 * Path operators that fill the run with its baseline-left at (x, y), `size` units per em,
 * y pointing up (PDF user space). The caller sets the fill colour, and for drawn bold
 * (`run.stroke` > 0) the same colour as the stroking colour.
 */
export function runOperators(run: ShapedRun, x: number, y: number, size: number): PDFOperator[] {
  const k = size / run.upem;
  const bold = run.stroke > 0;
  const ops: PDFOperator[] = bold ? [pushGraphicsState(), setLineWidth(run.stroke * k), setLineJoin(LineJoinStyle.Round)] : [];
  for (const g of run.glyphs) {
    const ox = x + g.x * k;
    const oy = y + g.y * k;
    const X = (v: number) => ox + v * k;
    const Y = (v: number) => oy + v * k;
    let any = false;
    for (const c of g.cmds) {
      const v = c.values;
      switch (c.type) {
        case "M":
          ops.push(moveTo(X(v[0]), Y(v[1])));
          any = true;
          break;
        case "L":
          ops.push(lineTo(X(v[0]), Y(v[1])));
          break;
        case "Q":
          ops.push(appendQuadraticCurve(X(v[0]), Y(v[1]), X(v[2]), Y(v[3])));
          break;
        case "C":
          ops.push(appendBezierCurve(X(v[0]), Y(v[1]), X(v[2]), Y(v[3]), X(v[4]), Y(v[5])));
          break;
        case "Z":
          ops.push(closePath());
          break;
        default:
          throw new Error(`unknown glyph path command ${c.type}`);
      }
    }
    if (any) ops.push(bold ? fillAndStroke() : fill());
  }
  if (bold) ops.push(popGraphicsState());
  return ops;
}

export type TextStyle = {
  family: FontFamily;
  weight: number;
  size: number;
  /**
   * The line's default size, when the user may pick a bigger one: a line too long for its room
   * then shrinks as far as it would at the default before anything is cut, so a bigger size
   * never loses text that the default would have printed.
   */
  base?: number;
};

/**
 * Fit one line into `maxWidth`: shrink down to `minScale` of the size (of the smaller of the size
 * and `style.base`), then cut with "…". Returns the run and the size actually used.
 */
export function fitLine(text: string, style: TextStyle, maxWidth: number, minScale = 0.72): { run: ShapedRun; size: number } {
  const full = shape(text, style.family, style.weight);
  const width = (s: number, r: ShapedRun) => (r.advance * s) / r.upem;
  if (width(style.size, full) <= maxWidth) return { run: full, size: style.size };
  const shrunk = (maxWidth * full.upem) / full.advance;
  const smallest = Math.min(style.size, style.base ?? style.size) * minScale;
  if (shrunk >= smallest) return { run: full, size: shrunk };
  const size = smallest;
  // Cut on whole user-perceived characters (grapheme clusters) so a conjunct is never split.
  const parts = [...new Intl.Segmenter("bn", { granularity: "grapheme" }).segment(text)].map((s) => s.segment);
  let lo = 0;
  let hi = parts.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    const r = shape(parts.slice(0, mid).join("").trimEnd() + "…", style.family, style.weight);
    if (width(size, r) <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return { run: shape(parts.slice(0, lo).join("").trimEnd() + "…", style.family, style.weight), size };
}

/** Ascender and descender as fractions of the em (descender positive), for CSS-like line boxes. */
export function lineMetrics(family: FontFamily, weight: number): { ascent: number; descent: number } {
  const inst = instance(family, weight);
  const e = inst.font.hExtents();
  return { ascent: e.ascender / inst.upem, descent: -e.descender / inst.upem };
}
