// Finds every voter box of a list in the browser and checks their order (lib/ocr/pipeline).
// Only box positions and serials go to the server; the voter's details stay in the PDF.
// Each run starts from the first page: the server's order check needs one complete scan.
import { finishScanAction, saveScanPageAction, startScanAction } from "../actions";

export type ScanProgress =
  | { k: "loading"; what: string; pct?: number }
  | { k: "page"; pageNo: number; numPages: number };

export type ScanResult = { passed: boolean; found: number; expected: number | null; problem: string | null };

export async function scanList(
  documentId: string,
  ocrLang: "ben" | "ben+eng",
  onProgress: (p: ScanProgress) => void,
  shouldStop: () => boolean = () => false,
): Promise<ScanResult | null> {
  scanning.add(documentId);
  try {
    return await scan(documentId, ocrLang, onProgress, shouldStop);
  } finally {
    scanning.remove(documentId);
  }
}

async function scan(
  documentId: string,
  ocrLang: "ben" | "ben+eng",
  onProgress: (p: ScanProgress) => void,
  shouldStop: () => boolean,
): Promise<ScanResult | null> {
  onProgress({ k: "loading", what: "তালিকা আনা হচ্ছে…" });
  const start = await startScanAction({ documentId, restart: true });
  if (!start.ok) throw new Error(start.error);
  const pdfRes = await fetch(start.pdfUrl);
  if (!pdfRes.ok) throw new Error("download_failed");
  const pdfData = await pdfRes.arrayBuffer();

  // Heavy libraries are loaded only here (spec §8).
  const [{ loadPdf, renderPage }, { createBrowserEngine }, { runScan }] = await Promise.all([
    import("@/lib/ocr/render"),
    import("@/lib/ocr/engine"),
    import("@/lib/ocr/pipeline"),
  ]);
  const pdf = await loadPdf(pdfData);
  const loading = "প্রস্তুত হচ্ছে (প্রথমবার ১১ MB ডাউনলোড)…";
  onProgress({ k: "loading", what: loading, pct: 0 });
  const engine = await createBrowserEngine(ocrLang, (pct) => onProgress({ k: "loading", what: loading, pct }));
  try {
    const summary = await runScan({
      source: { numPages: pdf.doc.numPages, render: (n) => renderPage(pdf.doc, n) },
      engine,
      shouldStop,
      onProgress: (x) => onProgress({ k: "page", pageNo: x.pageNo, numPages: x.numPages }),
      onPage: async (page) => {
        if (page.voters.length === 0) return;
        const saved = await saveScanPageAction({
          documentId,
          pageNo: page.pageNo,
          voters: page.voters.map((v) => ({ serialNo: v.serialNo, readSerial: v.readSerial, bbox: v.bbox })),
        });
        if (!saved.ok) throw new Error(saved.error);
      },
    });
    if (shouldStop()) return null;
    const fin = await finishScanAction({
      documentId,
      pageCount: pdf.doc.numPages,
      expectedCount: summary.expectedCount,
      suspiciousPages: summary.suspiciousPages,
    });
    if (!fin.ok) throw new Error(fin.error);
    return { passed: fin.passed, found: fin.found, expected: fin.expected, problem: fin.problem };
  } finally {
    await engine.terminate();
    await pdf.destroy();
  }
}

export const scanError = (e: unknown) =>
  e instanceof Error && e.message === "rate_limited"
    ? "অনেকবার সংরক্ষণ হয়েছে। কিছুক্ষণ পরে আবার চালান।"
    : "তালিকা পড়া যায়নি। আবার চেষ্টা করুন।";

// Lists being read in this tab right now (the form and the table share it), so the table
// never starts a second reading of the same list.
const active = new Set<string>();
const listeners = new Set<() => void>();
let snapshot: ReadonlySet<string> = new Set();
const emit = () => {
  snapshot = new Set(active);
  for (const l of listeners) l();
};
export const scanning = {
  add: (id: string) => (active.add(id), emit()),
  remove: (id: string) => (active.delete(id), emit()),
  subscribe: (l: () => void) => (listeners.add(l), () => void listeners.delete(l)),
  get: () => snapshot,
};
