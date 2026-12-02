"use client";

import { useState } from "react";
import type { RunSummary, ScannedBox } from "@/lib/ocr/pipeline";

/** Dev only: scan a local PDF in the browser; shows box positions and serials (no voter text). */
export function OcrHarness() {
  const [log, setLog] = useState<string[]>([]);
  const [boxes, setBoxes] = useState<ScannedBox[]>([]);
  const [summary, setSummary] = useState<(RunSummary & { ms: number }) | null>(null);
  const add = (s: string) => setLog((l) => [...l, s]);

  async function run(file: File) {
    setLog([]);
    setBoxes([]);
    setSummary(null);
    const t0 = performance.now();
    // The same Web Worker scan the app uses, so the time shown is the real one.
    const { scanInWorker } = await import("@/lib/ocr/scan-client");
    const r = await scanInWorker({
      pdfData: await file.arrayBuffer(),
      lang: "ben",
      onLoading: (p) => p === 100 && add("model loaded"),
      onPage: (p) => {
        const off = p.voters.filter((v) => v.readSerial !== v.serialNo).length;
        add(`page ${p.pageNo}: ${p.boxes} boxes, ${off} serial mismatches${p.suspicious ? `, suspicious: ${p.suspicious}` : ""}`);
        setBoxes((b) => [...b, ...p.voters]);
      },
    });
    if (r) {
      add(`pdf: ${r.numPages} pages`);
      setSummary({ ...r.summary, ms: Math.round(performance.now() - t0) });
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <input type="file" accept="application/pdf" data-testid="pdf" onChange={(e) => e.target.files?.[0] && run(e.target.files[0])} />
      <pre className="card text-sm" data-testid="log">{log.join("\n")}</pre>
      {summary && (
        <p className="card" data-testid="summary">
          expected {String(summary.expectedCount)} · found {summary.found} · misread {summary.misread} · {summary.ms} ms
        </p>
      )}
      <div className="tbl card">
        <table>
          <tbody>
            {boxes.map((b) => (
              <tr key={b.serialNo}>
                <td>{b.serialNo}</td>
                <td>{b.readSerial ?? "—"}</td>
                <td>p{b.pageNo}</td>
                <td>{[b.bbox.x, b.bbox.y, b.bbox.w, b.bbox.h].map((v) => v.toFixed(3)).join(", ")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
