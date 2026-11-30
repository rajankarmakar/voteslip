"use client";

import { useState } from "react";
import {
  heightFor,
  JPG_MAX_WIDTH,
  JPG_MIN_WIDTH,
  JPG_PRESETS,
  jpgFileName,
  parseCustomWidth,
  posterToJpeg,
} from "@/lib/poster/jpg";
import { fmtNumber } from "@/lib/text";

type Choice = (typeof JPG_PRESETS)[number]["key"] | "custom";

/**
 * "JPG ডাউনলোড": exports the poster rendered on this page (inside #targetId) as a JPG
 * at a preset or custom width. Runs in the browser; nothing is uploaded.
 */
export function PosterJpgButton({ targetId, name }: { targetId: string; name?: string | null }) {
  const [choice, setChoice] = useState<Choice>("s"); // ছোট by default
  const [custom, setCustom] = useState("1500");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const n = (v: number) => fmtNumber(v, "bn");
  const customWidth = parseCustomWidth(custom);
  const width = choice === "custom" ? customWidth : JPG_PRESETS.find((p) => p.key === choice)!.width;

  async function download() {
    if (!width) return;
    const svg = document.querySelector<SVGSVGElement>(`#${targetId} svg`);
    if (!svg) return setMessage({ ok: false, text: "পোস্টার পাওয়া যায়নি।" });
    setBusy(true);
    setMessage(null);
    try {
      const blob = await posterToJpeg(svg, width);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = jpgFileName(name, width);
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setMessage({ ok: true, text: `ডাউনলোড হয়েছে (${n(width)} × ${n(heightFor(width))}, ${n(Math.round(blob.size / 1024))} KB)` });
    } catch {
      setMessage({ ok: false, text: "JPG তৈরি করা যায়নি। ছোট সাইজ দিয়ে আবার চেষ্টা করুন।" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-2" aria-busy={busy}>
      <div className="flex flex-wrap items-end gap-2">
        <label className="lbl">
          JPG সাইজ
          <select className="in !w-auto" value={choice} onChange={(e) => setChoice(e.target.value as Choice)} disabled={busy}>
            {JPG_PRESETS.map((p) => (
              <option key={p.key} value={p.key}>
                {p.label}: {n(p.width)} × {n(heightFor(p.width))}
              </option>
            ))}
            <option value="custom">কাস্টম</option>
          </select>
        </label>
        {choice === "custom" && (
          <label className="lbl">
            প্রস্থ (পিক্সেল)
            <input
              className="in !w-32"
              inputMode="numeric"
              maxLength={5}
              value={custom}
              onChange={(e) => setCustom(e.target.value)}
              aria-invalid={!customWidth || undefined}
              disabled={busy}
            />
          </label>
        )}
        <button type="button" className="btn" onClick={download} disabled={busy || !width}>
          {busy ? "তৈরি হচ্ছে…" : "JPG ডাউনলোড"}
        </button>
      </div>
      <p className="sub text-[13px]" aria-live="polite">
        {choice === "custom" && !customWidth ? (
          <span className="text-red-700">
            প্রস্থ {n(JPG_MIN_WIDTH)} থেকে {n(JPG_MAX_WIDTH)} পিক্সেলের মধ্যে দিন।
          </span>
        ) : message ? (
          <span className={message.ok ? "text-primary" : "text-red-700"}>{message.text}</span>
        ) : choice === "custom" ? (
          `উচ্চতা স্বয়ংক্রিয়: ${n(heightFor(customWidth!))} পিক্সেল`
        ) : (
          JPG_PRESETS.find((p) => p.key === choice)!.hint
        )}
      </p>
    </div>
  );
}
