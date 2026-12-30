"use client";

import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { boldStroke, type FieldStyle } from "@/lib/slips/text-style";
import { slipFont } from "./slip-font";

/** As lib/pdf/text fitLine: shrink to this share of the smaller of the size and the default. */
const MIN_SCALE = 0.72;

/**
 * One typed slip line that shrinks to fit its width, as the PDF does: a size is the most the line
 * prints at, and a bigger size never cuts text the default would have printed. Only past that
 * floor is it cut with "…". The line box keeps the chosen size's height, as in the PDF.
 */
export function FitLine({ style, base, lineHeight, css, children }: { style: FieldStyle; base: number; lineHeight: number; css?: CSSProperties; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      const put = (size: number) => {
        const f = slipFont({ size, weight: style.weight });
        el.style.fontSize = `${f.fontSize}px`;
        el.style.setProperty("-webkit-text-stroke", (f.WebkitTextStroke as string | undefined) ?? "");
      };
      put(style.size); // measure at the chosen size, left-aligned: a centred line that is too
      // wide spills past both edges, and scrollWidth would count only the right-hand part
      const align = el.style.textAlign;
      el.style.textAlign = "left";
      const cs = getComputedStyle(el);
      const pad = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
      // the text alone (scroll and client widths both include the padding); the drawn-bold
      // stroke spills past both ends, as the PDF counts it
      const stroke = (s: number) => boldStroke(s, style.weight);
      const need = el.scrollWidth - pad + stroke(style.size);
      const room = el.clientWidth - pad;
      el.style.textAlign = align;
      if (need > room && room > 0) put(Math.max((style.size * room) / need - 0.5, Math.min(style.size, base) * MIN_SCALE));
    };
    fit();
    // Kalpurush may still be loading: measure again once it is in
    let live = true;
    void document.fonts?.ready.then(() => live && fit());
    return () => void (live = false);
  }, [style.size, style.weight, base, children]);
  return (
    <div
      ref={ref}
      style={{ ...css, ...slipFont(style), lineHeight: `${lineHeight}px`, minHeight: lineHeight, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}
    >
      {children}
    </div>
  );
}
