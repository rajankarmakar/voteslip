// Dev only: render sample slip sheets to look at the layout against the approved design.
//   bun scripts/dev/slip-proof.ts <out-dir> [6|4|banner|banner4] [picture.jpg|png]
// Uses a SYNTHETIC voter list (made-up boxes, no personal data), writes slip-proof-<k>.pdf and
// a PNG of its first sheet.
import { createCanvas } from "@napi-rs/canvas";
import { composePart, type SlipSpec } from "../../lib/pdf/slip";
import { partsFor, type SlipsPerPage } from "../../lib/slips/order";
import { syntheticVoterList } from "../../tests/helpers/synthetic-list";
import { renderPdfPage } from "../../tests/helpers/pdf";

const outDir = process.argv[2];
const banner = process.argv[3] === "banner" || process.argv[3] === "banner4";
const perPage = (banner ? (process.argv[3] === "banner4" ? 4 : 6) : Number(process.argv[3] ?? 6)) as SlipsPerPage;
if (!outDir || (perPage !== 6 && perPage !== 4)) {
  console.error("usage: bun scripts/dev/slip-proof.ts <out-dir> [6|4|banner|banner4] [picture.jpg|png]");
  process.exit(1);
}
const picture = process.argv[4] ? new Uint8Array(await Bun.file(process.argv[4]).arrayBuffer()) : null;
const name = banner ? `banner${perPage}` : String(perPage);

const list = await syntheticVoterList(40);
const spec: SlipSpec = {
  perPage,
  design: banner ? "banner" : "classic",
  qrUrl: "https://voteslip.example/p/0123456789abcdef",
  text: {
    line1: "আসন্ন ত্রয়োদশ জাতীয় সংসদ নির্বাচন-২০২৬",
    line2: "কুমিল্লা-০৭ (চান্দিনা) আসন",
    footer: "প্রচারে: [দোকানের নাম] [মোবাইল]",
    centerName: "রহিমপুর সরকারি প্রাথমিক বিদ্যালয়",
    areaName: "তেতুইতলা",
    wardNo: 9,
    digits: "bn",
  },
};
const t0 = performance.now();
const pdf = await composePart(list.pdf, list.voters, spec, partsFor(list.voters.length, perPage)[0], picture);
console.log(`${list.voters.length} slips, ${pdf.length} bytes, ${(performance.now() - t0).toFixed(0)} ms`);
await Bun.write(`${outDir}/slip-proof-${name}.pdf`, pdf);

const img = await renderPdfPage(pdf, 0, 2);
const canvas = createCanvas(img.width, img.height);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
canvas.getContext("2d").putImageData(img as any, 0, 0);
await Bun.write(`${outDir}/slip-proof-${name}.png`, canvas.toBuffer("image/png"));
