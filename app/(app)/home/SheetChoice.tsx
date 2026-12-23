"use client";

import type { CSSProperties } from "react";
import { useT } from "@/lib/i18n/client";
import { bannerSlotTopLeft, bannerSpec, bestPicture } from "@/lib/slips/banner-layout";
import { classicCellOrigin, classicSheet } from "@/lib/slips/classic-layout";
import { ORIENTATIONS, a4, ptToMm, type Orientation } from "@/lib/slips/sheet";

// The sheet's orientation (A4 portrait or landscape) and what it means for the print: how the
// slips sit on the page, each slip's size, and (banner design) the picture shape that fills it.

type Design = "classic" | "banner";
type PerPage = 4 | 6;

/** Columns, rows and one slip's printed size in mm. */
export function sheetFacts(design: Design, perPage: PerPage, orientation: Orientation) {
  if (design === "banner") {
    const B = bannerSpec(perPage, orientation);
    return { cols: B.cols, rows: B.rows, w: Math.round(B.w / 10), h: Math.round(B.h / 10) };
  }
  const s = classicSheet(perPage, orientation);
  return { cols: s.cols, rows: s.rows, w: ptToMm(s.slip.w), h: ptToMm(s.slip.h) };
}

/** Portrait / landscape radios. `card`: the new-slip form's option cards; else plain radios. */
export function OrientationChoice({
  value,
  onChange,
  name,
  card,
}: {
  value: Orientation;
  onChange: (o: Orientation) => void;
  name: string;
  card?: (on: boolean) => CSSProperties;
}) {
  const t = useT();
  return (
    <div className={card ? "flex flex-wrap gap-2" : "flex flex-wrap gap-x-4"} role="radiogroup" aria-label={t.common.orientation}>
      {ORIENTATIONS.map((o) => (
        <label
          key={o}
          className={card ? "flex min-h-11 cursor-pointer items-center gap-2 rounded-[10px] px-4 py-2" : "flex min-h-11 items-center gap-2"}
          style={card?.(value === o)}
        >
          <input type="radio" name={name} checked={value === o} onChange={() => onChange(o)} />
          <PageIcon orientation={o} />
          {t.common.orientationName(o)}
        </label>
      ))}
    </div>
  );
}

function PageIcon({ orientation }: { orientation: Orientation }) {
  const [w, h] = orientation === "portrait" ? [12, 17] : [17, 12];
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
      <rect x={(20 - w) / 2} y={(20 - h) / 2} width={w} height={h} rx="1.5" fill="#fff" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

/** "2 × 3 on the page · each slip ≈ 97 × 90 mm" */
export function SheetLayoutLine({ design, perPage, orientation }: { design: Design; perPage: PerPage; orientation: Orientation }) {
  const t = useT();
  const f = sheetFacts(design, perPage, orientation);
  return <p className="sub text-[13px]">{t.common.sheetLayout(f.cols, f.rows, f.w, f.h)}</p>;
}

/** A small drawing of the sheet with its slips, so the classic sample shows the arrangement too. */
export function SheetThumb({ design, perPage, orientation, width = 96 }: { design: Design; perPage: PerPage; orientation: Orientation; width?: number }) {
  const page = a4(orientation);
  const k = width / page.w;
  const slots = Array.from({ length: perPage }, (_, slot) => {
    if (design === "banner") {
      const B = bannerSpec(perPage, orientation);
      const tl = bannerSlotTopLeft(slot, perPage, orientation);
      const mm = 72 / 254; // layout units (0.1 mm) to points
      return { x: tl.x * mm, y: tl.y * mm, w: B.w * mm, h: B.h * mm };
    }
    const s = classicSheet(perPage, orientation);
    const at = classicCellOrigin(perPage, slot, orientation);
    return { x: at.x, y: page.h - at.y - s.slip.h, w: s.slip.w, h: s.slip.h };
  });
  return (
    <svg width={width} height={page.h * k} viewBox={`0 0 ${page.w} ${page.h}`} aria-hidden="true" className="shrink-0">
      <rect x="0.5" y="0.5" width={page.w - 1} height={page.h - 1} fill="#fff" stroke="#8a8a84" strokeWidth={1 / k} />
      {slots.map((r, i) => (
        <rect key={i} x={r.x} y={r.y} width={r.w} height={r.h} fill="#e8efe9" stroke="#0f6b4f" strokeWidth={1.2 / k} />
      ))}
    </svg>
  );
}

/** The banner design's best picture size, for both orientations at this many per page. */
export function BestPicture({ perPage, orientation }: { perPage: PerPage; orientation: Orientation }) {
  const t = useT();
  return (
    <div className="flex flex-col gap-1 rounded-[10px] p-3 text-[13px]" style={{ background: "var(--color-ground)" }}>
      <span className="font-semibold">{t.newSlip.bestPicture}</span>
      <ul className="flex flex-col gap-0.5">
        {(["portrait", "landscape"] as const).map((o) => {
          const b = bestPicture(perPage, o);
          const on = o === orientation;
          return (
            <li key={o} style={on ? { fontWeight: 600, color: "var(--color-primary)" } : undefined}>
              {on ? "✓ " : ""}
              {t.newSlip.bestPictureFor(t.common.orientationName(o), b.px.w, b.px.h, Math.round(b.ratio * 10) / 10)}
            </li>
          );
        })}
      </ul>
      <span className="sub">{t.newSlip.bestPictureNote}</span>
    </div>
  );
}
