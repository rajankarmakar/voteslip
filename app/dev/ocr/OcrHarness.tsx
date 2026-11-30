"use client";

import { useState } from "react";
import type { OcrVoter, RunSummary } from "@/lib/ocr/pipeline";

export function OcrHarness() {
  const [log, setLog] = useState<string[]>([]);
  const [voters, setVoters] = useState<OcrVoter[]>([]);
  const [summary, setSummary] = useState<(RunSummary & { ms: number }) | null>(null);
  const add = (s: string) => setLog((l) => [...l, s]);

  async function run(file: File) {
    setLog([]);
    setVoters([]);
    setSummary(null);
    const t0 = performance.now();
    const [{ loadPdf, renderPage }, { createBrowserEngine }, { runOcr }] = await Promise.all([
      import("@/lib/ocr/render"),
      import("@/lib/ocr/engine"),
      import("@/lib/ocr/pipeline"),
    ]);
    const pdf = await loadPdf(await file.arrayBuffer());
    add(`pdf: ${pdf.doc.numPages} pages`);
    const engine = await createBrowserEngine("ben", (p) => p === 100 && add("model loaded"));
    add(`engine: ${engine.size} workers`);
    try {
      const s = await runOcr({
        source: { numPages: pdf.doc.numPages, render: (n) => renderPage(pdf.doc, n) },
        engine,
        onPage: (p) => {
          add(`page ${p.pageNo}: ${p.boxes} boxes, ${p.voters.filter((v) => v.needsReview).length} flagged${p.suspicious ? `, suspicious: ${p.suspicious}` : ""}`);
          setVoters((v) => [...v, ...p.voters]);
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
          expected {String(summary.expectedCount)} · found {summary.found} · flagged {summary.flagged} · {summary.ms} ms
        </p>
      )}
      <div className="tbl card">
        <table>
          <tbody>
            {voters.map((v) => (
              <tr key={v.serialNo}>
                <td>{v.serialNo}</td>
                <td>{v.name}</td>
                <td>{v.voterNo}</td>
                <td>{v.dob}</td>
                <td>{v.issues.join(", ")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
