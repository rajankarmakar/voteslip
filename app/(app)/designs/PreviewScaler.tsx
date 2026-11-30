"use client";

import { useEffect, useRef, useState } from "react";

const MM = 96 / 25.4; // CSS px per mm
const PAGE_W = 210 * MM;
const PAGE_H = 297 * MM;

/** Shows a real-size A4 sheet scaled down to the available width. */
export function PreviewScaler({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.6);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setScale(Math.min(1, entry.contentRect.width / PAGE_W)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <div ref={ref} className="w-full max-w-[794px]">
      <div style={{ height: PAGE_H * scale, overflow: "hidden" }}>
        <div
          style={{ width: PAGE_W, transform: `scale(${scale})`, transformOrigin: "top left", boxShadow: "0 1px 6px rgba(0,0,0,.15)" }}
        >
          {children}
        </div>
      </div>
    </div>
  );
}
