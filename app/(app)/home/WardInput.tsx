"use client";

import { fmtDigits, toAsciiDigits } from "@/lib/text";

/**
 * The ward number, typed (1–99). Bangla or English digits are both accepted; the value is kept
 * as ASCII digits ("" = none) and shown in the user's digit style. "0" or "00" means none.
 */
export function WardInput({
  value,
  onChange,
  digits,
  className,
}: {
  value: string;
  onChange: (v: string) => void;
  digits: "bn" | "en";
  className: string;
}) {
  return (
    <input
      className={className}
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
