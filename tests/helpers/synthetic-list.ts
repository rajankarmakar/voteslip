// A made-up "government voter list" PDF for slip tests and proofs: A4 portrait pages with a
// 3 × 6 grid of ruled boxes, each holding a serial and fake Latin text. No personal data.
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import type { VoterBox } from "@/lib/pdf/slip";

const A4 = { w: 595.28, h: 841.89 };
const COLS = 3;
const ROWS = 6;
const MARGIN = 30;

export async function syntheticVoterList(count: number): Promise<{ pdf: Uint8Array; voters: VoterBox[] }> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bw = (A4.w - 2 * MARGIN) / COLS;
  const bh = (A4.h - 2 * MARGIN) / ROWS;
  const voters: VoterBox[] = [];
  let page = doc.addPage([A4.w, A4.h]);
  for (let i = 0; i < count; i++) {
    const k = i % (COLS * ROWS);
    if (i > 0 && k === 0) page = doc.addPage([A4.w, A4.h]);
    const col = k % COLS;
    const row = Math.floor(k / COLS);
    const x = MARGIN + col * bw;
    const yTop = A4.h - MARGIN - row * bh;
    page.drawRectangle({ x, y: yTop - bh, width: bw, height: bh, borderColor: rgb(0, 0, 0), borderWidth: 0.8 });
    const serial = String(i + 1).padStart(3, "0");
    page.drawText(`${serial}. Name: Voter ${serial}`, { x: x + 6, y: yTop - 18, size: 10, font });
    page.drawText(`Voter No: 0000000${serial}`, { x: x + 6, y: yTop - 34, size: 9, font });
    page.drawText("Father: Example", { x: x + 6, y: yTop - 48, size: 9, font });
    page.drawText("Mother: Example", { x: x + 6, y: yTop - 62, size: 9, font });
    page.drawText("Address: Example village", { x: x + 6, y: yTop - 76, size: 9, font });
    voters.push({
      pageNo: doc.getPageCount(),
      bbox: { x: x / A4.w, y: (A4.h - yTop) / A4.h, w: bw / A4.w, h: bh / A4.h },
    });
  }
  return { pdf: await doc.save(), voters };
}
