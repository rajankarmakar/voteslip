"use client";

import type { CSSProperties } from "react";
import { fmtDigits, toAsciiDigits } from "@/lib/text";

/**
 * The ward number, typed (1–99). Bangla or English digits are both accepted; the value is kept
 * as ASCII digits ("" = none) and shown in the user's digit style. "0" or "00" means none.
 */
export function WardInput({
  id,
  value,
  onChange,
  digits,
  className,
  style,
}: {
  id?: string;
  value: string;
  onChange: (v: string) => void;
  digits: "bn" | "en";
  className: string;
  style?: CSSProperties;
}) {
  return (
    <input
      id={id}
      className={className}
      style={style}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      maxLength={2}
      placeholder="—"
      value={fmtDigits(value, digits)}
      onChange={(e) => onChange(toAsciiDigits(e.target.value).replace(/\D/g, "").slice(0, 2))}
    />
  );
}

/** The form's ward value for saving: a number 1–99, or null. */
export const wardValue = (v: string) => Number(v) || null;
