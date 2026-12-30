"use client";

import { useState } from "react";
import { WEIGHTS, type FieldStyle, type Weight } from "@/lib/slips/text-style";
import { fmtDigits, toAsciiDigits } from "@/lib/text";
import { useT } from "@/lib/i18n/client";

/**
 * One slip line's size (− n +) and weight (a dropdown), shown on the line's label row
 * (approved mockup: artifact 1dwYQXAECCiUmxvHC9EscR). `min`/`max`: the layout's limits.
 */
export function TextStyleControls({
  label,
  value,
  min,
  max,
  digits,
  onChange,
}: {
  label: string;
  value: FieldStyle;
  min: number;
  max: number;
  digits: "bn" | "en";
  onChange: (s: FieldStyle) => void;
}) {
  const t = useT();
  const size = (n: number) => onChange({ ...value, size: Math.min(max, Math.max(min, n)) });
  // what is being typed; settled (and pulled within the limits) on Enter or leaving the box
  const [draft, setDraft] = useState<string | null>(null);
  const settle = () => {
    const n = parseInt(draft ?? "", 10);
    if (!Number.isNaN(n)) size(n);
    setDraft(null);
  };
  const step = "flex h-full w-[38px] shrink-0 items-center justify-center bg-[var(--color-ground)] text-[20px] leading-none text-[var(--color-ink)] disabled:opacity-40";
  return (
    <div className="flex items-center gap-2">
      <div role="group" aria-label={t.newSlip.sizeOf(label)} className="flex h-11 w-[120px] items-center overflow-hidden rounded-[10px] border-[1.5px] border-[#b9c3be] bg-white">
        <button type="button" className={step} aria-label={t.newSlip.smaller} disabled={value.size <= min} onClick={() => size(value.size - 1)}>
          −
        </button>
        <input
          type="text"
          inputMode="numeric"
          autoComplete="off"
          maxLength={2}
          aria-label={t.newSlip.sizeOf(label)}
          value={draft ?? fmtDigits(String(value.size), digits)}
          onChange={(e) => setDraft(toAsciiDigits(e.target.value).replace(/\D/g, "").slice(0, 2))}
          onBlur={settle}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              settle();
            }
          }}
          className="h-full w-0 min-w-0 flex-1 border-0 bg-white text-center text-[16px] font-semibold tabular-nums text-[var(--color-ink)]"
        />
        <button type="button" className={step} aria-label={t.newSlip.bigger} disabled={value.size >= max} onClick={() => size(value.size + 1)}>
          +
        </button>
      </div>
      <div className="relative h-11 w-[130px] shrink-0">
        <select
          aria-label={t.newSlip.weightOf(label)}
          value={value.weight}
          onChange={(e) => onChange({ ...value, weight: Number(e.target.value) as Weight })}
          className="h-full w-full cursor-pointer appearance-none rounded-[10px] border-[1.5px] border-[#b9c3be] bg-white pl-3.5 pr-10 text-[15px] font-semibold leading-none text-[var(--color-ink)]"
        >
          {WEIGHTS.map((w) => (
            <option key={w} value={w}>
              {t.newSlip.weights[w]}
            </option>
          ))}
        </select>
        {/* our own chevron, centred in the box (the browser's arrow is hidden) */}
        <svg
          aria-hidden="true"
          width="16"
          height="16"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-[var(--color-ink)]"
        >
          <path d="M4 6l4 4 4-4" />
        </svg>
      </div>
    </div>
  );
}
