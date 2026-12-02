// Typed slip text (headers, centre, area, footer…) drawn as vector glyph outlines.
//
// pdf-lib cannot shape Bangla: conjuncts, reph and vowel signs need OpenType shaping (GSUB/GPOS).
// HarfBuzz shapes the text, and each glyph's outline is written into the PDF as a filled path,
// so the print looks exactly like the font, needs no embedded font and cannot be re-flowed.
// Only text the user typed goes through here, never voter data (that is copied as boxes).
//
// No "server-only": also used by scripts and tests. Fonts: assets/fonts (SIL OFL, see OFL.txt).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as hb from "harfbuzzjs";
import {
  appendBezierCurve,
  appendQuadraticCurve,
  closePath,
  fill,
  lineTo,
  moveTo,
  type PDFOperator,
} from "pdf-lib";

export type FontFamily = "sans" | "serif";

const FILES: Record<FontFamily, string> = {
  sans: "NotoSansBengali.ttf",
  serif: "NotoSerifBengali.ttf",
};

const fontDir = () => process.env.SLIP_FONT_DIR ?? join(process.cwd(), "assets", "fonts");

type Cmd = { type: string; values: number[] };

/** One shaped run, in font units (upem) at size 1 em = upem. */
export type ShapedRun = {
  upem: number;
  /** Advance width in font units. */
  advance: number;
  glyphs: { cmds: Cmd[]; x: number; y: number }[];
};

class FontInstance {
  private paths = new Map<number, Cmd[]>();
  constructor(
    readonly font: hb.Font,
    readonly upem: number,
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
  font.setVariations([new hb.Variation("wght", weight)]);
  inst = new FontInstance(font, face.upem);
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
    let pen = 0;
    const glyphs: ShapedRun["glyphs"] = [];
    for (let i = 0; i < infos.length; i++) {
      glyphs.push({ cmds: inst.path(infos[i].codepoint), x: pen + pos[i].xOffset, y: pos[i].yOffset });
      pen += pos[i].xAdvance;
    }
    return { upem: inst.upem, advance: pen, glyphs };
  }
}

/** Width of `text` at `size` (output units per em). */
export function measure(text: string, family: FontFamily, weight: number, size: number): number {
  const run = shape(text, family, weight);
  return (run.advance * size) / run.upem;
}

/**
 * Path operators that fill the run with its baseline-left at (x, y), `size` units per em,
 * y pointing up (PDF user space). The caller sets the fill colour.
 */
export function runOperators(run: ShapedRun, x: number, y: number, size: number): PDFOperator[] {
  const k = size / run.upem;
  const ops: PDFOperator[] = [];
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
    if (any) ops.push(fill());
  }
  return ops;
}

export type TextStyle = { family: FontFamily; weight: number; size: number };

/**
 * Fit one line into `maxWidth`: shrink down to `minScale` of the size, then cut with "…".
 * Returns the run and the size actually used.
 */
export function fitLine(text: string, style: TextStyle, maxWidth: number, minScale = 0.72): { run: ShapedRun; size: number } {
  const full = shape(text, style.family, style.weight);
  const width = (s: number, r: ShapedRun) => (r.advance * s) / r.upem;
  if (width(style.size, full) <= maxWidth) return { run: full, size: style.size };
  const shrunk = (maxWidth * full.upem) / full.advance;
  if (shrunk >= style.size * minScale) return { run: full, size: shrunk };
  const size = style.size * minScale;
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
