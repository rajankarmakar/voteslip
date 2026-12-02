// The scan, off the page's main thread (lib/ocr/scan-client.ts starts it). Box detection,
// crops, PNG encoding and the tesseract.js pool all run here, so the page stays smooth while a
// list is read. Pages are rendered by the page (pdf.js needs its document for fonts and
// canvases) and handed over as pixels; found boxes go back to the page, which saves them.
import { createBrowserEngine } from "./engine";
import type { RgbaImage } from "./image";
import { runScan, type PageResult, type RunSummary } from "./pipeline";

export type ToWorker =
  | { t: "start"; lang: "ben" | "ben+eng"; numPages: number }
  | { t: "reply"; id: number; value?: unknown; error?: string };

export type FromWorker =
  | { t: "call"; id: number; name: "render"; pageNo: number }
  | { t: "call"; id: number; name: "save"; page: PageResult }
  | { t: "loading"; pct: number }
  | { t: "progress"; pageNo: number; numPages: number }
  | { t: "done"; summary: RunSummary }
  | { t: "error"; message: string };

type Call = { name: "render"; pageNo: number } | { name: "save"; page: PageResult };

const post = (m: FromWorker) => (self as unknown as Worker).postMessage(m);
const waiting = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
let seq = 0;

/** Ask the page for something and wait for its reply. */
function call<T>(c: Call): Promise<T> {
  const id = ++seq;
  return new Promise<T>((resolve, reject) => {
    waiting.set(id, { resolve: resolve as (v: unknown) => void, reject });
    post({ t: "call", id, ...c });
  });
}

self.addEventListener("message", async (e: MessageEvent<ToWorker>) => {
  const m = e.data;
  if (m.t === "reply") {
    const w = waiting.get(m.id);
    waiting.delete(m.id);
    if (m.error) w?.reject(new Error(m.error));
    else w?.resolve(m.value);
    return;
  }
  try {
    const engine = await createBrowserEngine(m.lang, (pct) => post({ t: "loading", pct }));
    const summary = await runScan({
      source: { numPages: m.numPages, render: (pageNo) => call<RgbaImage>({ name: "render", pageNo }) },
      engine,
      onProgress: (p) => post({ t: "progress", pageNo: p.pageNo, numPages: p.numPages }),
      onPage: (page) => call<void>({ name: "save", page }),
    });
    post({ t: "done", summary });
  } catch (err) {
    post({ t: "error", message: (err as Error).message });
  }
});
