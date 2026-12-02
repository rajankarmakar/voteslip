import { fmtDigits } from "@/lib/text";

// The approved SlipCard (artifact R2fjGHWRua6CfDbNkMydNQ) as a small on-screen sample of the
// typed text. The real PDF is drawn by lib/pdf/slip.ts; here the voter's box is only a
// labelled placeholder (no made-up voter details) and the QR is a decorative pattern.

const CARD = {
  6: { h: 500, gap: 4, f2: 20, fi: 19, ff: 17, fgap: 12, rw: 250, fbadge: 26, q: 6, pw: 120, ph: 150 },
  4: { h: 772, gap: 10, f2: 24, fi: 23, ff: 21, fgap: 16, rw: 300, fbadge: 30, q: 8, pw: 180, ph: 240 },
} as const;

const W = 1120;

/** 21 × 21 cells: the three finder squares plus a fixed scatter (not a readable code). */
const QR_CELLS: boolean[] = (() => {
  const finder = (r: number, c: number, r0: number, c0: number) => {
    const y = r - r0;
    const x = c - c0;
    if (y < 0 || x < 0 || y > 6 || x > 6) return null;
    return y === 0 || y === 6 || x === 0 || x === 6 || (y >= 2 && y <= 4 && x >= 2 && x <= 4);
  };
  const cells: boolean[] = [];
  let seed = 7;
  for (let r = 0; r < 21; r++) {
    for (let c = 0; c < 21; c++) {
      let on = finder(r, c, 0, 0) ?? finder(r, c, 0, 14) ?? finder(r, c, 14, 0);
      const near = (r < 8 && c < 8) || (r < 8 && c > 12) || (r > 12 && c < 8);
      if (on === null) {
        if (near) on = false;
        else {
          seed = (seed * 1103515245 + 12345) % 2147483648;
          on = seed % 7 < 3;
        }
      }
      cells.push(on);
    }
  }
  return cells;
})();

export type PreviewText = {
  line1: string;
  line2: string;
  footer: string;
  centerName: string;
  areaName: string;
  wardNo: number | null;
};

const ellipsis = { whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" } as const;

export function SlipPreview({
  text,
  perPage,
  posterUrl,
  digits,
  width = 448,
}: {
  text: PreviewText;
  perPage: 4 | 6;
  posterUrl: string | null;
  digits: "bn" | "en";
  width?: number;
}) {
  const k = CARD[perPage];
  const scale = width / W;
  const ward = text.wardNo ? fmtDigits(String(text.wardNo).padStart(2, "0"), digits) : "";
  return (
    <div
      role="img"
      aria-label="স্লিপের নমুনা"
      style={{ width, height: k.h * scale, overflow: "hidden", borderRadius: 4, boxShadow: "0 1px 3px rgba(0,0,0,0.12)" }}
    >
      <div
        aria-hidden="true"
        style={{
          width: W,
          height: k.h,
          transform: `scale(${scale})`,
          transformOrigin: "0 0",
          boxSizing: "border-box",
          background: "#fff",
          border: "2px solid #111",
          padding: "16px 18px",
          display: "flex",
          gap: 18,
          color: "#111",
          overflow: "hidden",
        }}
      >
        <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: k.gap }}>
          <div style={{ textAlign: "center", fontWeight: 800, fontSize: 30, lineHeight: 1.2, minHeight: 36, ...ellipsis }}>{text.line1}</div>
          <div
            style={{
              textAlign: "center",
              fontWeight: 700,
              fontSize: k.f2,
              lineHeight: 1.3,
              minHeight: k.f2 * 1.3,
              borderBottom: "3px solid #111",
              paddingBottom: 3,
            }}
          >
            {text.line2}
          </div>
          <div style={{ fontSize: k.fi, lineHeight: 1.4, ...ellipsis }}>কেন্দ্রের নাম: {text.centerName}</div>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 16, fontSize: k.fi, lineHeight: 1.4, paddingRight: 40 }}>
            <span style={ellipsis}>ভোটার এলাকা: {text.areaName}</span>
            <span style={{ whiteSpace: "nowrap" }}>ওয়ার্ড: {ward}</span>
          </div>
          <div
            style={{
              flex: 1,
              minHeight: 0,
              border: "3px dashed #6b6b66",
              background: "#f1f1ec",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              textAlign: "center",
              fontSize: k.fi + 4,
              color: "#3d3d39",
              padding: 12,
            }}
          >
            ভোটারের বক্স — তালিকা থেকে হুবহু
          </div>
          <div style={{ marginTop: k.fgap, textAlign: "center", fontSize: k.ff, lineHeight: 1.3, minHeight: k.ff * 1.3, ...ellipsis }}>
            {text.footer}
          </div>
        </div>

        <div style={{ width: k.rw, flexShrink: 0, display: "flex", flexDirection: "column", gap: 8 }}>
          <div
            style={{
              background: "#111",
              color: "#fff",
              borderRadius: 8,
              padding: "4px 0",
              textAlign: "center",
              fontWeight: 800,
              fontSize: k.fbadge,
              lineHeight: 1.3,
            }}
          >
            ভোটার স্লিপ
          </div>
          <div
            style={{
              flex: 1,
              minHeight: 0,
              border: "3px solid #111",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "space-evenly",
              padding: 8,
              gap: 8,
            }}
          >
            <div style={{ display: "grid", gridTemplateColumns: `repeat(21, ${k.q}px)`, gridAutoRows: k.q, padding: 6, background: "#fff" }}>
              {QR_CELLS.map((on, i) => (
                <div key={i} style={{ background: on ? "#111" : "#fff" }} />
              ))}
            </div>
            {posterUrl ? (
              // Presigned GET or a local blob: URL; next/image would proxy through the server.
              // eslint-disable-next-line @next/next/no-img-element
              <img src={posterUrl} alt="" style={{ width: k.pw, height: k.ph, objectFit: "contain" }} />
            ) : (
              <BallotBox size={k.pw * 0.8} />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/** The ballot-box picture printed when a list has no poster (as in lib/pdf/slip.ts). */
function BallotBox({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" stroke="#111" strokeWidth="2.5" strokeLinejoin="round">
      <rect x="10" y="30" width="44" height="28" fill="#ddd" />
      <rect x="6" y="26" width="52" height="6" fill="#bbb" />
      <rect x="22" y="10" width="20" height="18" fill="#fff" />
      <path d="M26 20l4 3 8-8" />
    </svg>
  );
}
