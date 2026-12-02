"use client";

import { useEffect, useRef, useState } from "react";
import { fmtNumber } from "@/lib/text";
import { cancelUploads, clearUploads, queueUploads, useUploads } from "./uploads";

const ACCEPT = "application/pdf,.pdf,image/jpeg,image/png,image/webp";

function UpIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 16V4M7 9l5-5 5 5M4 20h16" />
    </svg>
  );
}

/** "আপলোড করুন": pick one or more PDFs or images. */
export function UploadButton() {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" className="btn gap-2" onClick={() => input.current?.click()}>
        <UpIcon />
        আপলোড করুন
      </button>
      <input
        ref={input}
        type="file"
        multiple
        accept={ACCEPT}
        className="hidden"
        onChange={(e) => {
          if (e.target.files) queueUploads(e.target.files);
          e.target.value = "";
        }}
      />
    </>
  );
}

export type Dragging = { count: number; pdf: number; image: number };

/**
 * Files dragged anywhere over the page: returns what is being dragged (for the overlay), or
 * null. Dropping them anywhere on the page uploads them, so a near miss never makes the browser
 * open the file instead.
 */
export function useFileDrop(): Dragging | null {
  const [drag, setDrag] = useState<Dragging | null>(null);
  useEffect(() => {
    let depth = 0;
    const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth++;
      const items = Array.from(e.dataTransfer?.items ?? []).filter((i) => i.kind === "file");
      setDrag({
        count: items.length,
        pdf: items.filter((i) => i.type === "application/pdf").length,
        image: items.filter((i) => i.type.startsWith("image/")).length,
      });
    };
    const over = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
    };
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDrag(null);
    };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setDrag(null);
      if (e.dataTransfer?.files.length) queueUploads(e.dataTransfer.files);
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragover", over);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragover", over);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop);
    };
  }, []);
  return drag;
}

/** The tinted "drop here" cover over the files box. */
export function DropOverlay({ drag, digits }: { drag: Dragging; digits: "bn" | "en" }) {
  const n = (v: number) => fmtNumber(v, digits);
  const parts = [drag.pdf > 0 && `${n(drag.pdf)}টি পিডিএফ`, drag.image > 0 && `${n(drag.image)}টি ছবি`].filter(Boolean).join(", ");
  return (
    <div className="pointer-events-none absolute inset-[-2px] z-20 flex flex-col items-center justify-center gap-2.5 rounded-[14px] border-2 border-dashed border-[var(--color-primary)] bg-[rgba(227,241,234,.93)] text-center">
      <span className="inline-flex h-[72px] w-[72px] items-center justify-center rounded-full bg-[var(--color-primary)] text-white">
        <UpIcon size={34} />
      </span>
      <div className="text-[22px] font-bold text-[#0b5a41]">ছেড়ে দিন — আপলোড শুরু হবে</div>
      {drag.count > 0 && (
        <div className="text-[14px] text-[#3b4a42]">
          {n(drag.count)}টি ফাইল{parts && ` · ${parts}`}
        </div>
      )}
    </div>
  );
}

/** Progress while files go up, then a short summary (with any file that failed, and why). */
export function UploadStrip({ digits }: { digits: "bn" | "en" }) {
  const { items, busy } = useUploads();
  const n = (v: number) => fmtNumber(v, digits);

  // Leaving mid-upload loses the rest: ask first.
  useEffect(() => {
    if (!busy) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [busy]);

  if (items.length === 0) return null;
  const current = items.find((x) => x.status === "uploading");
  const left = items.filter((x) => x.status === "waiting" || x.status === "uploading").length;
  const done = items.filter((x) => x.status === "done").length;
  const reused = items.filter((x) => x.status === "reused").length;
  const failed = items.filter((x) => x.status === "failed");
  const cancelled = items.filter((x) => x.status === "cancelled").length;

  if (busy) {
    const pct = current?.pct ?? 0;
    return (
      <div className="flex flex-wrap items-center gap-3 rounded-[10px] bg-[var(--color-ground)] px-3.5 py-2.5" aria-live="polite">
        <span className="text-[var(--color-primary)]">
          <UpIcon size={20} />
        </span>
        <span className="text-[14px] font-semibold">{n(left)}টি ফাইল আপলোড হচ্ছে</span>
        <span className="min-w-0 flex-[1_1_200px] truncate text-[13px] text-[var(--color-muted)]">{current ? `${current.name} · ${n(pct)}%` : "শুরু হচ্ছে…"}</span>
        <span role="progressbar" aria-label="আপলোড" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} className="h-2 w-40 overflow-hidden rounded bg-[var(--color-primary-tint)]">
          <i className="block h-2 bg-[var(--color-primary)] transition-[width]" style={{ width: `${pct}%` }} />
        </span>
        <button type="button" className="ib" aria-label="আপলোড বাতিল" onClick={cancelUploads}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>
    );
  }

  const summary = [
    done > 0 && `${n(done)}টি ফাইল আপলোড হয়েছে`,
    reused > 0 && `${n(reused)}টি আগে থেকেই ছিল`,
    failed.length > 0 && `${n(failed.length)}টি হয়নি`,
    cancelled > 0 && `${n(cancelled)}টি বাতিল`,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <div role="status" className={`flex flex-col gap-1 rounded-[10px] px-3.5 py-2.5 ${failed.length ? "bg-[var(--color-warning-bg)]" : "bg-[var(--color-primary-tint)]"}`}>
      <div className="flex items-center gap-3">
        <span className="flex-1 text-[14px] font-semibold">{summary}</span>
        <button type="button" className="ib" aria-label="বন্ধ করুন" onClick={clearUploads}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>
      {failed.length > 0 && (
        <ul className="text-[13px] text-[#8a4107]">
          {failed.map((x) => (
            <li key={x.id}>
              {x.name}: {x.message}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
