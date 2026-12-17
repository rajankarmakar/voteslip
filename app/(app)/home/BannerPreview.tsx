"use client";

import { useEffect, useRef, useState } from "react";
import { fmtDigits } from "@/lib/text";
import { firstSheetAction } from "../actions";
import type { PreviewText } from "./SlipPreview";

// The banner design (lib/pdf/slip.ts, bannerFrameOperators) as its first printed sheet: A4
// landscape, 3 columns × 2 rows, the same sizes as the PDF in tenths of a millimetre. Once the
// list is checked, each slot shows the real voter box of that slot, cut from the user's own PDF
// in this browser (only box positions come from the server). Until then: grey placeholders.

const SHEET = { w: 2970, h: 2100 } as const;
const B = {
  w: 880,
  h: 970,
  colGap: 80,
  rowGap: 60,
  cols: 3,
  rows: 2,
  border: 4,
  inset: 18,
  bannerH: 430,
  info: 34,
} as const;
const MX = (SHEET.w - (B.cols * B.w + (B.cols - 1) * B.colGap)) / 2;
const MY = (SHEET.h - (B.rows * B.h + (B.rows - 1) * B.rowGap)) / 2;

const ellipsis = {
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
} as const;

/** The voter boxes of a list's first sheet, as object URLs (slot order); null: none yet. */
export type SheetBoxes = { total: number; slots: (string | null)[] };

/** Cuts the first sheet's voter boxes out of the list's PDF, once the list is checked. */
export function useFirstSheet(documentId: string | null, ready: boolean): SheetBoxes | null {
  const [boxes, setBoxes] = useState<{ id: string; v: SheetBoxes } | null>(null);
  useEffect(() => {
    if (!documentId || !ready) return;
    let live = true;
    const urls: string[] = [];
    (async () => {
      const sheet = await firstSheetAction(documentId);
      if (!sheet || !live) return;
      const res = await fetch(sheet.pdfUrl);
      if (!res.ok) return;
      const { loadPdf } = await import("@/lib/ocr/render");
      const pdf = await loadPdf(await res.arrayBuffer());
      try {
        const pages = new Map<number, HTMLCanvasElement>();
        const slots: (string | null)[] = [];
        for (const s of sheet.slots) {
          if (!live) return;
          if (!s) {
            slots.push(null);
            continue;
          }
          let canvas = pages.get(s.pageNo);
          if (!canvas) {
            const page = await pdf.doc.getPage(s.pageNo);
            const viewport = page.getViewport({ scale: 160 / 72 });
            canvas = document.createElement("canvas");
            canvas.width = Math.ceil(viewport.width);
            canvas.height = Math.ceil(viewport.height);
            const ctx = canvas.getContext("2d")!;
            ctx.fillStyle = "#fff";
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            await page.render({ canvas, canvasContext: ctx, viewport }).promise;
            page.cleanup();
            pages.set(s.pageNo, canvas);
          }
          const sx = Math.round(s.bbox.x * canvas.width);
          const sy = Math.round(s.bbox.y * canvas.height);
          const sw = Math.max(1, Math.round(s.bbox.w * canvas.width));
          const sh = Math.max(1, Math.round(s.bbox.h * canvas.height));
          const cut = document.createElement("canvas");
          cut.width = sw;
          cut.height = sh;
          cut.getContext("2d")!.drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);
          const blob = await new Promise<Blob | null>((r) => cut.toBlob(r, "image/png"));
          const url = blob ? URL.createObjectURL(blob) : null;
          if (url) urls.push(url);
          slots.push(url);
        }
        if (live) setBoxes({ id: documentId, v: { total: sheet.total, slots } });
      } finally {
        await pdf.destroy();
      }
    })().catch(() => {});
    return () => {
      live = false;
      for (const u of urls) URL.revokeObjectURL(u);
    };
  }, [documentId, ready]);
  return boxes && boxes.id === documentId && ready ? boxes.v : null;
}

export function BannerPreview({
  text,
  digits,
  pictureUrl,
  boxes,
  maxWidth = 560,
}: {
  text: PreviewText;
  digits: "bn" | "en";
  /** the list's picture; null: the header lines stand in the banner as text */
  pictureUrl: string | null;
  boxes: SheetBoxes | null;
  /** the sheet fills its container's width up to this */
  maxWidth?: number;
}) {
  const outer = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(maxWidth);
  useEffect(() => {
    const el = outer.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.min(maxWidth, Math.floor(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, [maxWidth]);
  const scale = width / SHEET.w;
  const ward = text.wardNo ? fmtDigits(String(text.wardNo).padStart(2, "0"), digits) : "";
  return (
    <div ref={outer} style={{ width: "100%", maxWidth }}>
      <div
        role="img"
        aria-label="প্রথম পাতার নমুনা"
        style={{
          width,
          height: SHEET.h * scale,
          overflow: "hidden",
          borderRadius: 4,
          boxShadow: "0 1px 3px rgba(0,0,0,0.12)",
          background: "#fff",
        }}
      >
        <div
          aria-hidden="true"
          style={{
            position: "relative",
            width: SHEET.w,
            height: SHEET.h,
            transform: `scale(${scale})`,
            transformOrigin: "0 0",
            color: "#111",
          }}
        >
          {Array.from({ length: 6 }, (_, slot) => {
            // slots run down each column (lib/slips/order)
            const col = Math.floor(slot / B.rows);
            const row = slot % B.rows;
            const box = boxes ? boxes.slots[slot] : undefined;
            if (boxes && box === null) return null; // empty slot after the last voter
            return (
              <div
                key={slot}
                style={{
                  position: "absolute",
                  left: MX + col * (B.w + B.colGap),
                  top: MY + row * (B.h + B.rowGap),
                  width: B.w,
                  height: B.h,
                  boxSizing: "border-box",
                  border: `${B.border}px solid #111`,
                  display: "flex",
                  flexDirection: "column",
                  padding: `${B.inset - B.border}px ${B.inset - B.border}px ${B.inset - B.border}px`,
                }}
              >
                <div
                  style={{
                    height: B.bannerH,
                    flexShrink: 0,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    overflow: "hidden",
                  }}
                >
                  {pictureUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={pictureUrl}
                      alt=""
                      style={{
                        maxWidth: "100%",
                        maxHeight: "100%",
                        objectFit: "contain",
                      }}
                    />
                  ) : (
                    <div
                      style={{
                        textAlign: "center",
                        width: "100%",
                        display: "flex",
                        flexDirection: "column",
                        gap: 16,
                      }}
                    >
                      {text.line1 && (
                        <div
                          style={{
                            fontWeight: 800,
                            fontSize: 62,
                            lineHeight: 1.3,
                            ...ellipsis,
                          }}
                        >
                          {text.line1}
                        </div>
                      )}
                      {text.line2 && (
                        <div
                          style={{
                            fontWeight: 700,
                            fontSize: 46,
                            lineHeight: 1.35,
                            ...ellipsis,
                          }}
                        >
                          {text.line2}
                        </div>
                      )}
                      {text.footer && (
                        <div
                          style={{
                            fontWeight: 500,
                            fontSize: 36,
                            lineHeight: 1.4,
                            ...ellipsis,
                          }}
                        >
                          {text.footer}
                        </div>
                      )}
                    </div>
                  )}
                </div>
                <div
                  style={{
                    margin: `10px -${B.inset - B.border}px 8px`,
                    borderTop: "4px solid #111",
                  }}
                />
                <div
                  style={{
                    fontSize: B.info,
                    lineHeight: 1.4,
                    fontWeight: 500,
                    ...ellipsis,
                  }}
                >
                  কেন্দ্রের নাম: {text.centerName}
                </div>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    gap: 16,
                    fontSize: B.info,
                    lineHeight: 1.4,
                    fontWeight: 500,
                  }}
                >
                  <span style={ellipsis}>ভোটার এলাকা: {text.areaName}</span>
                  <span
                    style={{
                      whiteSpace: "nowrap",
                      borderLeft: "3px solid #111",
                      paddingLeft: 13,
                    }}
                  >
                    ওয়ার্ড: {ward}
                  </span>
                </div>
                <div
                  style={{
                    margin: `6px -${B.inset - B.border}px 12px`,
                    borderTop: "3px solid #111",
                  }}
                />
                <div
                  style={{
                    flex: 1,
                    minHeight: 0,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  {box ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={box}
                      alt=""
                      style={{
                        maxWidth: "100%",
                        maxHeight: "100%",
                        objectFit: "contain",
                      }}
                    />
                  ) : (
                    <div
                      style={{
                        width: "100%",
                        height: "100%",
                        border: "3px dashed #6b6b66",
                        background: "#f1f1ec",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        textAlign: "center",
                        fontSize: 40,
                        color: "#3d3d39",
                        padding: 12,
                      }}
                    >
                      ভোটারের বক্স — তালিকা থেকে হুবহু
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
