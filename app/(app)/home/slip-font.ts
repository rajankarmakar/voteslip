import type { CSSProperties } from "react";
import { boldStroke, type FieldStyle } from "@/lib/slips/text-style";

/**
 * CSS for slip text in Kalpurush at a size and weight, drawn bold the way the PDF draws it
 * (a stroke in the text's own colour). `scale`: screen px per slip unit.
 */
export function slipFont(s: FieldStyle, scale = 1): CSSProperties {
  const size = s.size * scale;
  const stroke = boldStroke(size, s.weight);
  return {
    fontFamily: "var(--font-slip), serif",
    fontSize: size,
    fontWeight: 400,
    fontSynthesis: "none",
    WebkitTextStroke: stroke > 0 ? `${stroke.toFixed(2)}px currentColor` : undefined,
  };
}
