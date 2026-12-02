// Runs a scan in a Web Worker (lib/ocr/scan.worker.ts) so the page never freezes while a list
// is read. The page only renders PDF pages (pdf.js) and saves what the worker found.
// Browser-only: import it lazily, where a list is scanned.
import { loadPdf, renderPage } from "./render";
import type { PageResult, RunSummary } from "./pipeline";
import type { FromWorker, ToWorker } from "./scan.worker";

export type WorkerScanOptions = {
  pdfData: ArrayBuffer;
  lang: "ben" | "ben+eng";
  /** Model download, 0..100 (the first time only; then cached). */
  onLoading?: (pct: number) => void;
  onProgress?: (p: { pageNo: number; numPages: number }) => void;
  /** Called with each page's boxes; the scan waits for it, and its error ends the scan. */
  onPage?: (page: PageResult) => Promise<void> | void;
  shouldStop?: () => boolean;
};

/** The scan's summary and page count, or null when stopped. */
export async function scanInWorker(o: WorkerScanOptions): Promise<{ summary: RunSummary; numPages: number } | null> {
  const pdf = await loadPdf(o.pdfData);
  const numPages = pdf.doc.numPages;
  const worker = new Worker(new URL("./scan.worker.ts", import.meta.url), { type: "module" });
  const send = (m: ToWorker, transfer: Transferable[] = []) => worker.postMessage(m, transfer);
  let timer: ReturnType<typeof setInterval> | undefined;
  try {
    return await new Promise((resolve, reject) => {
      // Stopping ends the worker at once, its OCR workers with it.
      timer = setInterval(() => o.shouldStop?.() && resolve(null), 250);
      worker.onerror = (e) => reject(new Error(e.message || "scan_worker_failed"));
      worker.onmessage = async (e: MessageEvent<FromWorker>) => {
        const m = e.data;
        if (m.t === "loading") return o.onLoading?.(m.pct);
        if (m.t === "progress") return o.onProgress?.(m);
        if (m.t === "done") return resolve({ summary: m.summary, numPages });
        if (m.t === "error") return reject(new Error(m.message));
        try {
          if (m.name === "render") {
            const img = await renderPage(pdf.doc, m.pageNo);
            const value = { width: img.width, height: img.height, data: img.data };
            send({ t: "reply", id: m.id, value }, [img.data.buffer]);
          } else {
            await o.onPage?.(m.page);
            send({ t: "reply", id: m.id });
          }
        } catch (err) {
          send({ t: "reply", id: m.id, error: (err as Error).message });
        }
      };
      send({ t: "start", lang: o.lang, numPages });
    });
  } finally {
    clearInterval(timer);
    worker.terminate();
    await pdf.destroy();
  }
}
