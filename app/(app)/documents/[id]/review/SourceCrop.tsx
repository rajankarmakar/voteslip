"use client";

import { useEffect, useRef, useState } from "react";
import type { RgbaImage } from "@/lib/ocr/image";
import type { LoadedPdf } from "@/lib/ocr/render";
import { pdfUrlAction } from "./actions";

// Re-renders the original voter box from the user's PDF (no crop images are stored, spec §10 step 11).
// One PDF load per review session; the last few rendered pages are kept in memory.

type Bbox = { x: number; y: number; w: number; h: number };

let pdfPromise: { id: string; p: Promise<LoadedPdf> } | null = null;
const pageCache = new Map<number, Promise<RgbaImage>>();

async function getPdf(documentId: string): Promise<LoadedPdf> {
  if (pdfPromise?.id === documentId) return pdfPromise.p;
  pageCache.clear();
  const p = (async () => {
    const url = await pdfUrlAction(documentId);
    if (!url) throw new Error("not_found");
    const res = await fetch(url);
    if (!res.ok) throw new Error("download_failed");
    const { loadPdf } = await import("@/lib/ocr/render");
    return loadPdf(await res.arrayBuffer());
  })();
  pdfPromise = { id: documentId, p };
  p.catch(() => (pdfPromise = null));
  return p;
}

async function getPage(documentId: string, pageNo: number): Promise<RgbaImage> {
  let p = pageCache.get(pageNo);
  if (!p) {
    p = (async () => {
      const [pdf, { renderPage }] = await Promise.all([getPdf(documentId), import("@/lib/ocr/render")]);
      return renderPage(pdf.doc, pageNo, 150); // lower DPI is plenty for viewing
    })();
    pageCache.set(pageNo, p);
    if (pageCache.size > 4) pageCache.delete(pageCache.keys().next().value!);
    p.catch(() => pageCache.delete(pageNo));
  }
  return p;
}

export function SourceCrop({ documentId, pageNo, bbox }: { documentId: string; pageNo: number; bbox: Bbox }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    // Remounted per voter (the editor is keyed by voter id), so the initial "loading" state is fresh.
    let cancelled = false;
    getPage(documentId, pageNo)
      .then((page) => {
        if (cancelled || !ref.current) return;
        const sx = Math.round(bbox.x * page.width);
        const sy = Math.round(bbox.y * page.height);
        const sw = Math.max(1, Math.round(bbox.w * page.width));
        const sh = Math.max(1, Math.round(bbox.h * page.height));
        const full = new OffscreenCanvas(page.width, page.height);
        full.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(page.data), page.width, page.height), 0, 0);
        const c = ref.current;
        c.width = sw;
        c.height = sh;
        c.getContext("2d")!.drawImage(full, sx, sy, sw, sh, 0, 0, sw, sh);
        setState("ready");
      })
      .catch(() => !cancelled && setState("error"));
    return () => {
      cancelled = true;
    };
  }, [documentId, pageNo, bbox.x, bbox.y, bbox.w, bbox.h]);

  return (
    <div className="flex flex-col gap-1">
      <canvas
        ref={ref}
        role="img"
        aria-label="মূল পিডিএফ থেকে ভোটার বক্স"
        className="w-full rounded border border-border bg-white"
        style={{ display: state === "ready" ? "block" : "none" }}
      />
      {state === "loading" && <div className="ph" style={{ height: 120 }}>মূল বক্স লোড হচ্ছে…</div>}
      {state === "error" && <div className="ph" style={{ height: 120 }}>মূল বক্স দেখানো যায়নি</div>}
    </div>
  );
}
