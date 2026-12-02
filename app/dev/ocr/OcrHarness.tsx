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
    const [{ loadPdf, renderPage }, { createBrowserEngine }, { runScan }] = await Promise.all([
      import("@/lib/ocr/render"),
      import("@/lib/ocr/engine"),
      import("@/lib/ocr/pipeline"),
    ]);
    const pdf = await loadPdf(await file.arrayBuffer());
    add(`pdf: ${pdf.doc.numPages} pages`);
    const engine = await createBrowserEngine("ben", (p) => p === 100 && add("model loaded"));
    add(`engine: ${engine.size} workers`);
    try {
      const s = await runScan({
        source: { numPages: pdf.doc.numPages, render: (n) => renderPage(pdf.doc, n) },
        engine,
        onPage: (p) => {
          const off = p.voters.filter((v) => v.readSerial !== v.serialNo).length;
          add(`page ${p.pageNo}: ${p.boxes} boxes, ${off} serial mismatches${p.suspicious ? `, suspicious: ${p.suspicious}` : ""}`);
          setBoxes((b) => [...b, ...p.voters]);
        },
      });
      setSummary({ ...s, ms: Math.round(performance.now() - t0) });
    } finally {
      await engine.terminate();
      await pdf.destroy();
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
