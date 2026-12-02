// Dev only: box copy on a real voter list. Personal data: run on your own machine, never commit
// the output.
//   SAMPLE_VOTER_PDF=… bun scripts/dev/box-copy-bench.ts <out-dir>
// Writes <out-dir>/box-copy-sample-6.pdf and -4.pdf (every voter of the list, cut-and-stack
// order, A4 landscape, slot outlines only: the slip frame and texts come later) and measures
// a 3,000-slip part (500 sheets at 6 per page) for time, memory and file size.
import { PDFDocument, rgb } from "pdf-lib";
import { detectGrid } from "../../lib/ocr/detectGrid";
import { SourcePages, drawBox, fitBox, toPointBox, type PointBox } from "../../lib/pdf/box-copy";
import { layoutSheets, partsFor, slotPosition, type SlipsPerPage } from "../../lib/slips/order";
import { renderPdfPages } from "../../tests/helpers/pdf";

const path = process.env.SAMPLE_VOTER_PDF;
const outDir = process.argv[2];
if (!path || !outDir) {
  console.error("usage: SAMPLE_VOTER_PDF=<voter list.pdf> bun scripts/dev/box-copy-bench.ts <out-dir>");
  process.exit(1);
}

const A4L = { w: 841.89, h: 595.28 };
const MARGIN = 14;
const GAP = 8;

/** The voter-details area of a slip cell (approved design: left part, under the header). */
function infoArea(perPage: SlipsPerPage, slot: number) {
  const { col, row } = slotPosition(perPage, slot);
  const rows = perPage / 2;
  const cw = (A4L.w - 2 * MARGIN - GAP) / 2;
  const ch = (A4L.h - 2 * MARGIN - GAP * (rows - 1)) / rows;
  const cx = MARGIN + col * (cw + GAP);
  const cy = A4L.h - MARGIN - (row + 1) * ch - row * GAP;
  const cell = { x: cx, y: cy, w: cw, h: ch };
  // design proportions: details box ≈ 73% of width, ≈ 46% (6/page) / 58% (4/page) of height, mid-left
  const w = cw * 0.73 - 10;
  const h = ch * (perPage === 6 ? 0.46 : 0.58);
  return { cell, area: { x: cx + 8, y: cy + ch * 0.17, w, h } };
}

const data = new Uint8Array(await Bun.file(path).arrayBuffer());
const src = await PDFDocument.load(data);
const imgs = await renderPdfPages(path, 200);
const voters: { page: number; box: { x: number; y: number; w: number; h: number } }[] = [];
imgs.forEach((img, page) => {
  const v = src.getPage(page).getCropBox();
  const W = (v.width * 200) / 72;
  const H = (v.height * 200) / 72;
  for (const b of detectGrid(img).boxes) voters.push({ page, box: { x: b.x / W, y: b.y / H, w: b.w / W, h: b.h / H } });
});
console.log(`${voters.length} voter boxes found`);

async function build(perPage: SlipsPerPage, count: number) {
  const out = await PDFDocument.create();
  const pages = await SourcePages.load(out, data);
  const pbs: PointBox[] = voters.map((v) => toPointBox(pages.page(v.page), v.box));
  for (const part of partsFor(count, perPage)) {
    for (const sheet of layoutSheets(part.count, perPage)) {
      const page = out.addPage([A4L.w, A4L.h]);
      for (const [slot, i] of sheet.entries()) {
        const { cell, area } = infoArea(perPage, slot);
        page.drawRectangle({ ...{ x: cell.x, y: cell.y, width: cell.w, height: cell.h }, borderColor: rgb(0.6, 0.6, 0.6), borderWidth: 0.5 });
        if (i === null) continue;
        const v = voters[(part.start + i) % voters.length]; // the bench repeats the list's voters
        const pb = pbs[(part.start + i) % voters.length];
        drawBox(page, await pages.embedded(v.page), pb, fitBox(pb, area));
      }
    }
  }
  return out.save();
}

for (const k of [6, 4] as const) {
  const bytes = await build(k, voters.length);
  await Bun.write(`${outDir}/box-copy-sample-${k}.pdf`, bytes);
  console.log(`sample ${k}/page: ${Math.ceil(voters.length / k)} sheets, ${(bytes.length / 1024).toFixed(0)} KB`);
}

const rss0 = process.memoryUsage().rss;
const t0 = performance.now();
const big = await build(6, 3000);
const ms = performance.now() - t0;
const rss = process.memoryUsage().rss;
console.log(
  `bench 3,000 slips (500 sheets, 6/page): ${(ms / 1000).toFixed(2)} s, ` +
    `${(big.length / 1024 / 1024).toFixed(2)} MB, RSS ${(rss0 / 1048576).toFixed(0)} → ${(rss / 1048576).toFixed(0)} MB`,
);
