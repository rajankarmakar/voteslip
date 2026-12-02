"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import type { PageResult } from "@/lib/ocr/pipeline";
import type { DocStatus } from "@/lib/labels";
import { fmtDigits, fmtNumber } from "@/lib/text";
import { finishOcrAction, saveOcrPageAction, startOcrAction } from "./actions";

type Props = {
  documentId: string;
  status: DocStatus;
  problem: string | null;
  savedVoters: number;
  ocrLang: "ben" | "ben+eng";
  digits: "bn" | "en";
};

type Phase =
  | { k: "idle" }
  | { k: "loading"; what: string; pct?: number }
  | { k: "running"; pageNo: number; numPages: number; step: string; done?: number; total?: number }
  | { k: "done"; ok: boolean; found: number; expected: number | null; problem: string | null }
  | { k: "error"; message: string };

const STEP = { render: "পাতা তৈরি হচ্ছে", detect: "বক্স খোঁজা হচ্ছে", ocr: "ক্রমিক মেলানো হচ্ছে" } as const;

/**
 * Finds every voter box in the list and checks their order. Each run starts from the first
 * page: the server's order check needs one complete scan. Only box positions and serials
 * are sent to the server; the voter's details stay in the PDF.
 */
export function Processor(p: Props) {
  const [phase, setPhase] = useState<Phase>({ k: "idle" });
  const [current, setCurrent] = useState<PageResult | null>(null);
  const [pageLog, setPageLog] = useState<{ pageNo: number; boxes: number; mismatched: number; suspicious: string | null }[]>([]);
  const stopRef = useRef(false);
  const n = (v: number) => fmtNumber(v, p.digits);
  const serial = (v: number) => fmtDigits(String(v).padStart(3, "0"), p.digits);

  const ready = p.status === "ocr_done" || p.status === "reviewed";
  const failed = p.status === "failed";

  async function run() {
    stopRef.current = false;
    setPageLog([]);
    setCurrent(null);
    try {
      setPhase({ k: "loading", what: "তালিকা আনা হচ্ছে…" });
      const start = await startOcrAction({ documentId: p.documentId, restart: true });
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
      setPhase({ k: "loading", what: loading, pct: 0 });
      const engine = await createBrowserEngine(p.ocrLang, (pct) => setPhase({ k: "loading", what: loading, pct }));

      try {
        const summary = await runScan({
          source: { numPages: pdf.doc.numPages, render: (n) => renderPage(pdf.doc, n) },
          engine,
          shouldStop: () => stopRef.current,
          onProgress: (x) =>
            setPhase({ k: "running", pageNo: x.pageNo, numPages: x.numPages, step: STEP[x.step], done: x.done, total: x.total }),
          onPage: async (page) => {
            setCurrent(page);
            setPageLog((l) => [
              ...l,
              {
                pageNo: page.pageNo,
                boxes: page.boxes,
                mismatched: page.voters.filter((v) => v.readSerial !== v.serialNo).length,
                suspicious: page.suspicious,
              },
            ]);
            if (page.voters.length === 0) return;
            const saved = await saveOcrPageAction({
              documentId: p.documentId,
              pageNo: page.pageNo,
              voters: page.voters.map((v) => ({ serialNo: v.serialNo, readSerial: v.readSerial, bbox: v.bbox })),
            });
            if (!saved.ok) throw new Error(saved.error);
          },
        });
        if (stopRef.current) {
          setPhase({ k: "idle" });
          return;
        }
        const fin = await finishOcrAction({
          documentId: p.documentId,
          pageCount: pdf.doc.numPages,
          expectedCount: summary.expectedCount,
          suspiciousPages: summary.suspiciousPages,
        });
        if (!fin.ok) throw new Error(fin.error);
        setPhase({ k: "done", ok: fin.passed, found: fin.found, expected: fin.expected, problem: fin.problem });
      } finally {
        await engine.terminate();
        await pdf.destroy();
      }
    } catch (e) {
      const code = e instanceof Error ? e.message : "";
      setPhase({
        k: "error",
        message:
          code === "rate_limited"
            ? "অনেকবার সংরক্ষণ হয়েছে। কিছুক্ষণ পরে আবার চালান।"
            : "বক্স খোঁজা যায়নি। আবার চেষ্টা করুন।",
      });
    }
  }

  const busy = phase.k === "loading" || phase.k === "running";
  const problemLines = (text: string | null) => (text ?? "").split("\n").filter(Boolean);

  return (
    <>
      <div className="card row" style={{ alignItems: "center" }}>
        {phase.k === "running" ? (
          <b>
            পাতা {n(phase.pageNo)} / {n(phase.numPages)} · {phase.step}
            {phase.total ? ` (${n(phase.done ?? 0)}/${n(phase.total)})` : ""}
          </b>
        ) : phase.k === "loading" ? (
          <b>
            {phase.what}
            {phase.pct != null ? ` ${n(phase.pct)}%` : ""}
          </b>
        ) : (
          <b>
            {ready
              ? `প্রস্তুত · ${n(p.savedVoters)} জন ভোটার, ক্রম মিলেছে`
              : failed
                ? "এই তালিকা থেকে স্লিপ তৈরি হবে না"
                : "ভোটার বক্স খুঁজতে প্রস্তুত"}
          </b>
        )}

        {!busy && (
          <button className={ready ? "btn o" : "btn"} type="button" onClick={run}>
            {ready || failed ? "আবার শুরু থেকে চালান" : "ভোটার বক্স খুঁজুন"}
          </button>
        )}
        {busy && (
          <button className="btn o" type="button" onClick={() => (stopRef.current = true)}>
            থামান
          </button>
        )}
      </div>

      {phase.k === "running" && phase.total ? (
        <div className="bar" role="progressbar" aria-valuenow={phase.done} aria-valuemin={0} aria-valuemax={phase.total}>
          <i style={{ width: `${Math.round(((phase.done ?? 0) / phase.total) * 100)}%` }} />
        </div>
      ) : null}

      {phase.k === "error" && (
        <p role="alert" className="text-red-700">
          {phase.message}
        </p>
      )}

      {phase.k === "idle" && failed && p.problem && (
        <div className="card flex flex-col gap-2" role="status">
          <h2>সমস্যা</h2>
          {problemLines(p.problem).map((l) => (
            <p key={l} className="tag w">
              {l}
            </p>
          ))}
          <p className="sub">ভোটারের তথ্য ভুল ছাপার ঝুঁকি না নিয়ে স্লিপ তৈরি বন্ধ রাখা হয়েছে। আরও পরিষ্কার পিডিএফ আপলোড করুন।</p>
        </div>
      )}

      {phase.k === "done" && (
        <div className="card flex flex-col gap-2" role="status">
          <h2>
            {phase.expected != null
              ? `${n(phase.found)} / ${n(phase.expected)} জন ভোটার পাওয়া গেছে`
              : `${n(phase.found)} জন ভোটার পাওয়া গেছে`}
          </h2>
          {phase.ok ? (
            <p className="tag">ক্রম মিলেছে — স্লিপ তৈরির জন্য প্রস্তুত</p>
          ) : (
            <>
              {problemLines(phase.problem).map((l) => (
                <p key={l} className="tag w">
                  {l}
                </p>
              ))}
              <p className="sub">ভোটারের তথ্য ভুল ছাপার ঝুঁকি না নিয়ে স্লিপ তৈরি বন্ধ রাখা হয়েছে। আরও পরিষ্কার পিডিএফ আপলোড করুন।</p>
            </>
          )}
          <div>
            <Link className="btn" href="/documents">
              তালিকায় ফিরুন
            </Link>
          </div>
        </div>
      )}

      <div className="row" style={{ alignItems: "flex-start" }}>
        <div className="card" style={{ flex: 2, minWidth: 320 }}>
          <h2>{current ? `পাতা ${n(current.pageNo)}: ${n(current.boxes)}টি বক্স` : "বক্স"}</h2>
          {current && current.voters.length > 0 ? (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 8 }}>
              {current.voters.map((v) => {
                const match = v.readSerial === v.serialNo;
                return (
                  <div
                    key={v.serialNo}
                    style={{
                      border: match ? "1.5px solid #16211C" : "2px dashed #B45309",
                      padding: 6,
                      fontSize: 12,
                      background: "#fff",
                      minHeight: 48,
                    }}
                  >
                    ক্রমিক {serial(v.serialNo)}
                    <br />
                    <span style={{ color: "var(--color-muted)" }}>
                      {match ? "মিলেছে" : v.readSerial == null ? "পড়া যায়নি" : `পড়া গেছে ${serial(v.readSerial)}`}
                    </span>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="sub">{current ? "এই পাতায় ভোটার বক্স নেই (প্রচ্ছদ বা ফাঁকা পাতা)।" : "চালালে এখানে বক্স দেখা যাবে।"}</p>
          )}
        </div>
        <div className="card col">
          <h2>পাতার অবস্থা</h2>
          {pageLog.length === 0 ? (
            <p className="sub">—</p>
          ) : (
            <ul className="flex flex-col gap-1">
              {pageLog.map((l) => (
                <li key={l.pageNo} className="flex items-center gap-2">
                  পাতা {n(l.pageNo)}:
                  <span className="tag">{n(l.boxes)}টি বক্স</span>
                  {l.mismatched > 0 && <span className="tag w">{n(l.mismatched)}টি ক্রমিক মেলেনি</span>}
                  {l.suspicious && <span className="tag w">বিন্যাস সন্দেহজনক</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </>
  );
}
