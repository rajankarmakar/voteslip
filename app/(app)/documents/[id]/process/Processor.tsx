"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import type { PageResult } from "@/lib/ocr/pipeline";
import { fmtDigits, fmtNumber } from "@/lib/text";
import { finishOcrAction, saveOcrPageAction, startOcrAction } from "./actions";

type Props = {
  documentId: string;
  status: "pending" | "uploaded" | "processing" | "ocr_done" | "reviewed";
  savedPages: number[];
  savedVoters: number;
  lastSerial: number;
  ocrLang: "ben" | "ben+eng";
  digits: "bn" | "en";
};

type Phase =
  | { k: "idle" }
  | { k: "loading"; what: string; pct?: number }
  | { k: "running"; pageNo: number; numPages: number; step: string; done?: number; total?: number }
  | { k: "done"; found: number; flagged: number; expected: number | null; missing: number[] }
  | { k: "error"; message: string };

const STEP = { render: "পাতা তৈরি হচ্ছে", detect: "বক্স খোঁজা হচ্ছে", ocr: "লেখা পড়া হচ্ছে" } as const;

export function Processor(p: Props) {
  const [phase, setPhase] = useState<Phase>({ k: "idle" });
  const [current, setCurrent] = useState<PageResult | null>(null);
  const [pageLog, setPageLog] = useState<{ pageNo: number; boxes: number; flagged: number; suspicious: string | null }[]>([]);
  const stopRef = useRef(false);
  const n = (v: number) => fmtNumber(v, p.digits);
  const serial = (v: number) => fmtDigits(String(v).padStart(3, "0"), p.digits);

  const alreadyDone = p.status === "ocr_done" || p.status === "reviewed";
  const canResume = p.status === "processing" && p.savedPages.length > 0;

  async function run(restart: boolean) {
    stopRef.current = false;
    setPageLog([]);
    setCurrent(null);
    try {
      setPhase({ k: "loading", what: "তালিকা আনা হচ্ছে…" });
      const start = await startOcrAction({ documentId: p.documentId, restart });
      if (!start.ok) throw new Error(start.error);
      const pdfRes = await fetch(start.pdfUrl);
      if (!pdfRes.ok) throw new Error("download_failed");
      const pdfData = await pdfRes.arrayBuffer();

      // Heavy libraries are loaded only here (spec §8).
      const [{ loadPdf, renderPage }, { createBrowserEngine }, { runOcr }] = await Promise.all([
        import("@/lib/ocr/render"),
        import("@/lib/ocr/engine"),
        import("@/lib/ocr/pipeline"),
      ]);
      const pdf = await loadPdf(pdfData);
      setPhase({ k: "loading", what: "OCR প্রস্তুত হচ্ছে (প্রথমবার ১১ MB ডাউনলোড)…", pct: 0 });
      const engine = await createBrowserEngine(p.ocrLang, (pct) =>
        setPhase({ k: "loading", what: "OCR প্রস্তুত হচ্ছে (প্রথমবার ১১ MB ডাউনলোড)…", pct }),
      );

      try {
        const resume = !restart && canResume;
        const summary = await runOcr({
          source: { numPages: pdf.doc.numPages, render: (n) => renderPage(pdf.doc, n) },
          engine,
          skipPages: resume ? new Set(p.savedPages) : undefined,
          lastSerial: resume ? p.lastSerial : 0,
          shouldStop: () => stopRef.current,
          onProgress: (x) =>
            setPhase({ k: "running", pageNo: x.pageNo, numPages: x.numPages, step: STEP[x.step], done: x.done, total: x.total }),
          onPage: async (page) => {
            setCurrent(page);
            setPageLog((l) => [
              ...l,
              { pageNo: page.pageNo, boxes: page.boxes, flagged: page.voters.filter((v) => v.needsReview).length, suspicious: page.suspicious },
            ]);
            if (page.voters.length === 0) return;
            const saved = await saveOcrPageAction({
              documentId: p.documentId,
              pageNo: page.pageNo,
              voters: page.voters.map((v) => ({
                serialNo: v.serialNo,
                name: v.name,
                voterNo: v.voterNo,
                father: v.father,
                mother: v.mother,
                profession: v.profession,
                dob: v.dob,
                address: v.address,
                bbox: v.bbox,
                ocrConfidence: v.ocrConfidence,
                needsReview: v.needsReview,
                issues: v.issues,
              })),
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
        });
        if (!fin.ok) throw new Error(fin.error);
        setPhase({ k: "done", found: fin.found, flagged: fin.flagged, expected: fin.expected, missing: fin.missing });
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
            ? "অনেকবার সংরক্ষণ হয়েছে। কিছুক্ষণ পরে আবার চালান — যেখানে থেমেছে সেখান থেকে চলবে।"
            : "OCR চালানো যায়নি। আবার চেষ্টা করুন — যেখানে থেমেছে সেখান থেকে চলবে।",
      });
    }
  }

  const busy = phase.k === "loading" || phase.k === "running";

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
            {alreadyDone
              ? `OCR সম্পন্ন · ${n(p.savedVoters)} জন ভোটার`
              : canResume
                ? `আংশিক সম্পন্ন · ${n(p.savedVoters)} জন ভোটার সংরক্ষিত`
                : "OCR শুরু করতে প্রস্তুত"}
          </b>
        )}

        {!busy && !alreadyDone && (
          <button className="btn" type="button" onClick={() => run(false)}>
            {canResume ? "যেখানে থেমেছে সেখান থেকে চালান" : "স্বয়ংক্রিয় ক্রপ ও OCR চালান"}
          </button>
        )}
        {!busy && (alreadyDone || canResume) && (
          <button className="btn o" type="button" onClick={() => run(true)}>
            আবার শুরু থেকে চালান (আগের ফলাফল মুছে যাবে)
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

      {phase.k === "done" && (
        <div className="card flex flex-col gap-2" role="status">
          <h2>
            {phase.expected != null
              ? `${n(phase.found)} / ${n(phase.expected)} জন ভোটার পাওয়া গেছে`
              : `${n(phase.found)} জন ভোটার পাওয়া গেছে`}
          </h2>
          {phase.missing.length > 0 && (
            <p className="tag w">অনুপস্থিত ক্রমিক: {phase.missing.map(serial).join(", ")}</p>
          )}
          <p>
            <span className={phase.flagged ? "tag w" : "tag"}>{n(phase.flagged)}টি বক্স যাচাই দরকার</span>
          </p>
          <div>
            <Link className="btn" href={`/documents/${p.documentId}/review`}>
              OCR যাচাই করুন
            </Link>
          </div>
        </div>
      )}

      <div className="row" style={{ alignItems: "flex-start" }}>
        <div className="card" style={{ flex: 2, minWidth: 320 }}>
          <h2>{current ? `পাতা ${n(current.pageNo)}: ${n(current.boxes)}টি বক্স` : "বক্স"}</h2>
          {current && current.voters.length > 0 ? (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 8 }}>
              {current.voters.map((v) => (
                <div
                  key={v.serialNo}
                  style={{
                    border: v.needsReview ? "2px dashed #B45309" : "1.5px solid #16211C",
                    padding: 6,
                    fontSize: 12,
                    background: "#fff",
                    minHeight: 64,
                  }}
                >
                  ক্রমিক {serial(v.serialNo)}
                  <br />
                  <span style={{ color: "var(--color-muted)" }}>{v.name ?? "নাম পড়া যায়নি"}</span>
                </div>
              ))}
            </div>
          ) : (
            <p className="sub">{current ? "এই পাতায় ভোটার বক্স নেই (প্রচ্ছদ বা ফাঁকা পাতা)।" : "OCR চালালে এখানে বক্স দেখা যাবে।"}</p>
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
                  {l.flagged > 0 && <span className="tag w">{n(l.flagged)}টি যাচাই</span>}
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
