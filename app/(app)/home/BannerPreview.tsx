"use client";

import { useEffect, useRef, useState } from "react";
import { bannerLayout, bannerSlotTopLeft, bannerSpec, type Box } from "@/lib/slips/banner-layout";
import type { Orientation } from "@/lib/slips/sheet";
import { fmtDigits } from "@/lib/text";
import { firstSheetAction } from "../actions";
import type { PreviewText } from "./SlipPreview";
import { DEFAULT_STYLES, type TextStyles } from "@/lib/slips/text-style";
import { slipFont } from "./slip-font";
import { FitLine } from "./FitLine";

// The banner design (lib/pdf/slip.ts, bannerFrameOperators) as its first printed sheet: A4
// either way up, laid out by the same lib/slips/banner-layout as the PDF. Once the
// list is checked, each slot shows the real voter box of that slot, cut from the user's own PDF
// in this browser (only box positions come from the server). Until then: grey placeholders.


const ellipsis = {
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
} as const;

/** The voter boxes of a list's first sheet, as object URLs (slot order); null: none yet. */
export type SheetBoxes = { total: number; slots: (string | null)[] };

/** Cuts the first sheet's voter boxes out of the list's PDF, once the list is checked. */
export function useFirstSheet(documentId: string | null, ready: boolean, perPage: 4 | 6): SheetBoxes | null {
  const [boxes, setBoxes] = useState<{ id: string; perPage: 4 | 6; v: SheetBoxes } | null>(null);
  useEffect(() => {
    if (!documentId || !ready) return;
    let live = true;
    const urls: string[] = [];
    (async () => {
      const sheet = await firstSheetAction({ documentId, perPage });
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
        if (live) setBoxes({ id: documentId, perPage, v: { total: sheet.total, slots } });
      } finally {
        await pdf.destroy();
      }
    })().catch(() => {});
    return () => {
      live = false;
      for (const u of urls) URL.revokeObjectURL(u);
    };
  }, [documentId, ready, perPage]);
  return boxes && boxes.id === documentId && boxes.perPage === perPage && ready ? boxes.v : null;
}

const at = (r: Box) => ({ position: "absolute", left: r.x, top: r.y, width: r.w, height: r.h }) as const;

export function BannerPreview({
  text,
  digits,
  pictureUrl,
  boxes,
  perPage,
  orientation,
  maxWidth = 560,
  styles,
}: {
  /** each line's size and weight, as the PDF prints them (default: the layout's defaults) */
  styles?: TextStyles;
  text: PreviewText;
  digits: "bn" | "en";
  /** the list's picture; null: the header lines stand in the banner as text */
  pictureUrl: string | null;
  boxes: SheetBoxes | null;
  perPage: 4 | 6;
  orientation: Orientation;
  /** the sheet fills its container's width up to this (a portrait sheet: about 0.7 of it, so it is no taller) */
  maxWidth?: number;
}) {
  const cap = orientation === "portrait" ? Math.round(maxWidth * 0.71) : maxWidth;
  const outer = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(cap);
  useEffect(() => {
    const el = outer.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.min(cap, Math.floor(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, [cap]);

  // The banner's height follows the picture's shape, as in the PDF: read its pixel size.
  const [size, setSize] = useState<{ url: string; w: number; h: number } | null>(null);
  useEffect(() => {
    if (!pictureUrl) return;
    const img = new Image();
    img.onload = () => setSize({ url: pictureUrl, w: img.naturalWidth, h: img.naturalHeight });
    img.src = pictureUrl;
    return () => void (img.onload = null);
  }, [pictureUrl]);
  const pic = pictureUrl ? (size?.url === pictureUrl ? size : { w: 2, h: 1 }) : null; // 2:1 until it is read
  const B = bannerSpec(perPage, orientation);
  const SHEET = B.sheet;
  const L = bannerLayout(pic, perPage, orientation);

  const scale = width / SHEET.w;
  const ward = text.wardNo ? fmtDigits(String(text.wardNo).padStart(2, "0"), digits) : "";
  const def = DEFAULT_STYLES[perPage === 6 ? "banner6" : "banner4"];
  const st = styles ?? def;
  const row = st.area.size >= st.ward.size ? st.area : st.ward;
  return (
    <div ref={outer} style={{ width: "100%", maxWidth: cap }}>
      <div
        role="img"
        aria-label="প্রথম পাতার নমুনা"
        style={{ width, height: SHEET.h * scale, overflow: "hidden", borderRadius: 4, boxShadow: "0 1px 3px rgba(0,0,0,0.12)", background: "#fff" }}
      >
        <div aria-hidden="true" style={{ position: "relative", width: SHEET.w, height: SHEET.h, transform: `scale(${scale})`, transformOrigin: "0 0", color: "#111" }}>
          {Array.from({ length: perPage }, (_, slot) => {
            const box = boxes ? boxes.slots[slot] : undefined;
            if (boxes && box === null) return null; // empty slot after the last voter
            const tl = bannerSlotTopLeft(slot, perPage, orientation);
            return (
              <div key={slot} style={{ position: "absolute", left: tl.x, top: tl.y, width: B.w, height: B.h, background: "#fff" }}>
                {L.picture && pictureUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={pictureUrl} alt="" style={{ ...at(L.picture), objectFit: "contain" }} />
                ) : (
                  <div style={{ ...at(L.banner), display: "flex", flexDirection: "column", justifyContent: "center", gap: 16, textAlign: "center" }}>
                    {text.line1 && (
                      <FitLine style={st.line1} base={def.line1.size} lineHeight={st.line1.size * 1.3} css={{ padding: "0 10px" }}>
                        {text.line1}
                      </FitLine>
                    )}
                    {text.line2 && (
                      <FitLine style={st.line2} base={def.line2.size} lineHeight={st.line2.size * 1.35} css={{ padding: "0 10px" }}>
                        {text.line2}
                      </FitLine>
                    )}
                    {text.footer && (
                      <FitLine style={st.footer} base={def.footer.size} lineHeight={st.footer.size * 1.4} css={{ padding: "0 10px" }}>
                        {text.footer}
                      </FitLine>
                    )}
                  </div>
                )}
                {/* the border over the picture's edges, as in the PDF */}
                <div style={{ position: "absolute", inset: 0, border: `${B.border}px solid #111`, pointerEvents: "none" }} />
                <div style={{ ...at(L.rule), background: "#111" }} />
                <div style={{ ...slipFont(st.center), lineHeight: `${B.infoLh}px`, position: "absolute", left: B.inset, right: B.inset, top: L.row1, ...ellipsis }}>কেন্দ্রের নাম: {text.centerName}</div>
                <div style={{ lineHeight: `${B.infoLh}px`, position: "absolute", left: B.inset, right: B.inset, top: L.row2, display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 16, fontSize: row.size }}>
                  <span style={{ ...slipFont(st.area), ...ellipsis }}>ভোটার এলাকা: {text.areaName}</span>
                  <span style={{ ...slipFont(st.ward), whiteSpace: "nowrap", borderLeft: `${B.bar}px solid #111`, paddingLeft: 14 }}>ওয়ার্ড: {ward}</span>
                </div>
                <div style={{ ...at(L.voter), display: "flex", alignItems: "center", justifyContent: "center" }}>
                  {box ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={box} alt="" style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }} />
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
