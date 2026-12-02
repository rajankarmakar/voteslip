"use client";

import { useEffect, useState } from "react";
import type { SlipDownload, SlipJobView } from "@/lib/data/slips";
import { fmtDigits, fmtNumber } from "@/lib/text";
import { requestSlipsAction, slipDownloadsAction, slipJobAction } from "./actions";

const POLL_MS = 2_000;

const ERRORS: Record<string, string> = {
  rate_limited: "অনেকবার চেষ্টা হয়েছে। কিছুক্ষণ পরে আবার চেষ্টা করুন।",
};

const mb = (bytes: number, digits: "bn" | "en") => `${fmtDigits(Math.max(0.1, bytes / 1048576).toFixed(1), digits)} MB`;

/**
 * The list's slip PDFs: make them (or reuse the last ones while nothing changed), watch the
 * workers' progress, then download each part. Temporary home until the one-screen design (PR 8).
 */
export function SlipPdf({ documentId, initial, digits }: { documentId: string; initial: SlipJobView; digits: "bn" | "en" }) {
  const [job, setJob] = useState<SlipJobView>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [links, setLinks] = useState<SlipDownload[] | null>(null);
  const n = (v: number) => fmtNumber(v, digits);

  // Poll while the workers are busy.
  useEffect(() => {
    if (job.state !== "queued") return;
    const t = setTimeout(async () => {
      const next = await slipJobAction(documentId).catch(() => null);
      if (next) setJob(next);
      else setJob({ ...job }); // try again on the next tick
    }, POLL_MS);
    return () => clearTimeout(t);
  }, [job, documentId]);

  async function make() {
    setError(null);
    setLinks(null);
    setBusy(true);
    const r = await requestSlipsAction(documentId).catch(() => null);
    setBusy(false);
    if (!r) return setError("সার্ভারে সমস্যা হয়েছে। আবার চেষ্টা করুন।");
    if (!r.ok) return setError(ERRORS[r.error] ?? "তৈরি করা যায়নি। আবার চেষ্টা করুন।");
    setJob(r.job);
  }

  async function download() {
    setError(null);
    setBusy(true);
    const r = await slipDownloadsAction(documentId).catch(() => null);
    setBusy(false);
    if (!r) return setError("ডাউনলোড লিংক তৈরি করা যায়নি। আবার চেষ্টা করুন।");
    setLinks(r);
    if (r.length === 1) window.location.assign(r[0].url);
  }

  if (job.state === "unavailable") {
    return <p className="sub">তালিকাটি যাচাই হলে স্লিপ PDF তৈরি করা যাবে।</p>;
  }

  return (
    <div className="flex flex-col gap-3">
      {job.state === "none" && <p className="sub">এই তালিকার স্লিপ এখনো তৈরি হয়নি।</p>}
      {job.state === "stale" && <p className="sub">স্লিপের তথ্য বা পোস্টার বদলেছে। নতুন করে তৈরি করুন।</p>}
      {job.state === "failed" && (
        <p role="alert" className="text-[14px] text-red-700">
          স্লিপ তৈরি করা যায়নি। আবার চেষ্টা করুন।
        </p>
      )}
      {job.state === "queued" && (
        <div className="flex flex-col gap-2" aria-live="polite">
          <p className="sub">
            {n(job.total)} জন ভোটারের স্লিপ তৈরি হচ্ছে… ({n(job.done)}/{n(job.parts)} অংশ)
          </p>
          <div className="bar" role="progressbar" aria-valuemin={0} aria-valuemax={job.parts} aria-valuenow={job.done}>
            <i style={{ width: `${Math.max(4, (job.done / job.parts) * 100)}%` }} />
          </div>
        </div>
      )}
      {job.state === "done" && (
        <p className="sub">
          {n(job.total)} জন ভোটারের স্লিপ তৈরি{job.parts > 1 ? ` (${n(job.parts)} অংশে, প্রতিটি আলাদা করে কেটে সাজান)` : ""}।
        </p>
      )}

      <div className="flex gap-2">
        {job.state === "done" ? (
          <button type="button" className="btn" onClick={download} disabled={busy}>
            {busy ? "অপেক্ষা করুন…" : "PDF ডাউনলোড"}
          </button>
        ) : (
          job.state !== "queued" && (
            <button type="button" className="btn" onClick={make} disabled={busy}>
              {busy ? "অপেক্ষা করুন…" : "স্লিপ PDF তৈরি করুন"}
            </button>
          )
        )}
      </div>

      {links && links.length > 1 && (
        <ul className="flex flex-col gap-1">
          {links.map((l) => (
            <li key={l.part}>
              <a href={l.url} download={l.fileName}>
                অংশ {n(l.part + 1)} — {mb(l.sizeBytes, digits)}
              </a>
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p role="alert" className="text-[13px] text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
