"use client";

import { useState } from "react";

/** Waits for fonts and slip images, then opens the browser's print dialog ("Save as PDF"). */
export function PrintButton() {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className="btn"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await document.fonts.ready;
          const imgs = Array.from(document.querySelectorAll<HTMLImageElement>(".print-sheets img"));
          await Promise.all(imgs.map((img) => img.decode().catch(() => undefined)));
          window.print();
        } finally {
          setBusy(false);
        }
      }}
    >
      {busy ? "প্রস্তুত হচ্ছে…" : "প্রিন্ট / পিডিএফ সেভ করুন"}
    </button>
  );
}
