// Copy voter boxes from the government voter-list PDF into slip pages, unchanged.
//
// Nothing is retyped and nothing is rasterised: each source page is embedded ONCE per output
// file as a Form XObject (its original content stream, fonts and images, copied as they are),
// and every box is that XObject drawn again under a clip rectangle and a scale/translate.
// The pixels inside a box therefore come from the government's own drawing instructions.
//
// No "server-only": also used by scripts. Pure: bytes in, bytes out, no I/O.
import {
  PDFDocument,
  type PDFEmbeddedPage,
  type PDFPage,
  clip,
  concatTransformationMatrix,
  drawObject,
  endPath,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
} from "pdf-lib";

/** A box as fractions (0..1) of the source page as rendered (its CropBox), top-left origin. */
export type FractionBox = { x: number; y: number; w: number; h: number };

/** A box in source-page PDF points, bottom-left origin (PDF user space). */
export type PointBox = { left: number; bottom: number; width: number; height: number };

/**
 * Converts a rendered-page box (what box detection returns, as fractions) to PDF points.
 * Only unrotated pages: a /Rotate page is refused rather than risk a wrong crop.
 */
export function toPointBox(page: PDFPage, box: FractionBox): PointBox {
  const rot = ((page.getRotation().angle % 360) + 360) % 360;
  if (rot !== 0) throw new Error(`rotated source page (${rot}°) is not supported`);
  for (const v of [box.x, box.y, box.w, box.h]) if (!Number.isFinite(v)) throw new Error("invalid box");
  if (box.w <= 0 || box.h <= 0 || box.x < 0 || box.y < 0 || box.x + box.w > 1 + 1e-9 || box.y + box.h > 1 + 1e-9) {
    throw new Error("box outside the page");
  }
  const view = page.getCropBox(); // what a viewer shows and what box detection saw
  return {
    left: view.x + box.x * view.width,
    bottom: view.y + (1 - box.y - box.h) * view.height,
    width: box.w * view.width,
    height: box.h * view.height,
  };
}

/** Where one box goes on an output page: lower-left corner (points) and uniform scale. */
export type Placement = { x: number; y: number; scale: number };

/** Largest uniform scale that fits `box` inside `w`×`h`, centred: never stretched or squashed. */
export function fitBox(box: PointBox, area: { x: number; y: number; w: number; h: number }): Placement {
  const scale = Math.min(area.w / box.width, area.h / box.height);
  return {
    scale,
    x: area.x + (area.w - box.width * scale) / 2,
    y: area.y + (area.h - box.height * scale) / 2,
  };
}

/**
 * Embeds source pages into `out` lazily, once each, in the source's own coordinate space
 * (identity matrix, full MediaBox), so a PointBox can be drawn straight from it.
 */
export class SourcePages {
  private cache = new Map<number, PDFEmbeddedPage>();
  private constructor(
    private readonly out: PDFDocument,
    readonly src: PDFDocument,
  ) {}

  static async load(out: PDFDocument, sourcePdf: Uint8Array): Promise<SourcePages> {
    // updateMetadata: false — never touch the source document's own info.
    const src = await PDFDocument.load(sourcePdf, { updateMetadata: false });
    return new SourcePages(out, src);
  }

  get pageCount() {
    return this.src.getPageCount();
  }

  page(index: number): PDFPage {
    if (!Number.isInteger(index) || index < 0 || index >= this.src.getPageCount()) throw new Error(`no source page ${index}`);
    return this.src.getPage(index);
  }

  async embedded(index: number): Promise<PDFEmbeddedPage> {
    const hit = this.cache.get(index);
    if (hit) return hit;
    const page = this.page(index);
    const m = page.getMediaBox();
    const emb = await this.out.embedPage(
      page,
      { left: m.x, bottom: m.y, right: m.x + m.width, top: m.y + m.height },
      [1, 0, 0, 1, 0, 0],
    );
    this.cache.set(index, emb);
    return emb;
  }
}

/** One resource name per (output page, source page), however many boxes it shows. */
const names = new WeakMap<PDFPage, Map<PDFEmbeddedPage, ReturnType<PDFPage["node"]["newXObject"]>>>();

/**
 * Draws one source box onto `target`: clip to the placed box, then the source page scaled and
 * moved so that the box lands exactly there. Only the box is visible.
 */
export function drawBox(target: PDFPage, source: PDFEmbeddedPage, box: PointBox, at: Placement) {
  let byPage = names.get(target);
  if (!byPage) names.set(target, (byPage = new Map()));
  let name = byPage.get(source);
  if (!name) byPage.set(source, (name = target.node.newXObject("VsSrc", source.ref)));
  const s = at.scale;
  if (!(s > 0) || !Number.isFinite(s)) throw new Error("invalid scale");
  target.pushOperators(
    pushGraphicsState(),
    rectangle(at.x, at.y, box.width * s, box.height * s),
    clip(),
    endPath(),
    concatTransformationMatrix(s, 0, 0, s, at.x - s * box.left, at.y - s * box.bottom),
    drawObject(name),
    popGraphicsState(),
  );
}
