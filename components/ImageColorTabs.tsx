"use client";

import type { ImageColor } from "@/lib/poster/fields";

const OPTIONS: { value: ImageColor; label: string; hint: string }[] = [
  { value: "bw", label: "সাদা-কালো", hint: "ছবি ও প্রতীক সাদা-কালো" },
  { value: "color", label: "রঙিন", hint: "ছবি ও প্রতীক রঙিন" },
];

/**
 * Tabs above the poster preview: switch the candidate photo + symbol between black & white
 * and colour. Radio inputs (arrow keys work) so the value is submitted with the format form.
 */
export function ImageColorTabs({
  value,
  onChange,
  form,
}: {
  value: ImageColor;
  onChange: (v: ImageColor) => void;
  /** id of the <form> the choice is saved with. */
  form?: string;
}) {
  return (
    <div role="radiogroup" aria-label="পোস্টারে ছবি ও প্রতীকের রং" className="img-tabs">
      {OPTIONS.map((o) => (
        <label key={o.value} className={value === o.value ? "img-tab on" : "img-tab"} title={o.hint}>
          <input
            type="radio"
            form={form}
            name="imageColor"
            value={o.value}
            checked={value === o.value}
            onChange={() => onChange(o.value)}
            className="sr-only"
          />
          <span className={o.value === "bw" ? "img-tab-dot bw" : "img-tab-dot color"} aria-hidden />
          {o.label}
        </label>
      ))}
    </div>
  );
}
