// Slip templates (spec §11): plain HTML/CSS so the browser shapes Bangla correctly
// when printing. All user data renders as React text (never HTML). No hooks, so
// these work in server and client components alike.
import type { FormatTextField } from "@/lib/validation/formats";
import { fmtDigits } from "@/lib/text";
import { LAYOUT_SPEC, type SlipLayout } from "./layout";
import { fmtDate, fmtSerial } from "./serial";

export type SlipVoter = {
  serialNo: number;
  name: string | null;
  voterNo: string | null;
  father: string | null;
  mother: string | null;
  address: string | null;
  /** The voter's own list ward/area (export spans lists); falls back to the context's. */
  wardNo?: number | null;
  areaName?: string | null;
};

export type SlipCandidate = {
  position: string;
  name: string;
  symbolName: string | null;
  slogan: string | null;
  electionDate: string | null;
  /** Short-lived presigned GETs (or null). */
  photoUrl: string | null;
  symbolUrl: string | null;
};

export type SlipFormat = Record<FormatTextField, string | null>;

export type SlipContext = {
  candidate: SlipCandidate | null;
  format: SlipFormat | null;
  digits: "bn" | "en";
  wardNo: number | null;
  areaName: string | null;
};

function Img({ src, alt, className }: { src: string | null; alt: string; className: string }) {
  if (!src) return <div className={`${className} vs-ph`} aria-hidden />;
  // Presigned R2 URL; next/image would proxy (and cache) private images through the server.
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={alt} className={className} />;
}

function Line({ label, value, nowrap }: { label: string; value: string | null | undefined; nowrap?: boolean }) {
  if (!value) return null;
  return (
    <div>
      {label}: {nowrap ? <span className="vs-nowrap">{value}</span> : value}
    </div>
  );
}

export function Slip({ voter, serial, ctx, compact }: { voter: SlipVoter; serial: number; ctx: SlipContext; compact: boolean }) {
  const { candidate: c, format: f, digits } = ctx;
  const d = (v: string | number | null | undefined) => (v == null || v === "" ? null : fmtDigits(v, digits));
  const wardNo = voter.wardNo !== undefined ? voter.wardNo : ctx.wardNo;
  const areaName = voter.areaName !== undefined ? voter.areaName : ctx.areaName;
  const area = [wardNo != null ? `ওয়ার্ড ${d(String(wardNo).padStart(2, "0"))}` : null, areaName]
    .filter(Boolean)
    .join(", ");

  return (
    <article className={compact ? "vs-slip compact" : "vs-slip"}>
      {(f?.header1 || f?.header2) && (
        <header className="vs-center">
          {f?.header1 && <b className="vs-big">{f.header1}</b>}
          {f?.header2 && <div>{f.header2}</div>}
        </header>
      )}

      <div className="vs-mid">
        {c && <Img src={c.photoUrl} alt={c.name} className="vs-photo" />}
        <div className="vs-info">
          <b>
            ক্রমিক {fmtSerial(serial, digits)} · {voter.name ?? ""}
          </b>
          <Line label="ভোটার নং" value={d(voter.voterNo)} nowrap />
          <Line label="পিতা" value={voter.father} />
          {!compact && <Line label="মাতা" value={voter.mother} />}
          <Line label="ঠিকানা" value={voter.address} />
          {area && <div>{area}</div>}
        </div>
      </div>

      {(f?.body1 || f?.body2 || f?.body3) && (
        <div className="vs-center">
          {f?.body1 && <div>{f.body1}</div>}
          {f?.body2 && <b>{f.body2}</b>}
          {f?.body3 && <div>{f.body3}</div>}
        </div>
      )}

      {c && (
        <div className="vs-cand">
          <Img src={c.symbolUrl} alt={c.symbolName ?? "প্রতীক"} className="vs-symbol" />
          <div className="vs-center vs-grow">
            <b>
              {c.position} পদপ্রার্থী {c.name}
            </b>
            {c.symbolName && <div>প্রতীক: {c.symbolName}</div>}
            {c.slogan && <b>{c.slogan}</b>}
            {c.electionDate && <div>ভোটের তারিখ: {fmtDate(c.electionDate, digits)}</div>}
          </div>
        </div>
      )}

      {(f?.footer1 || f?.footer2) && (
        <footer className="vs-center vs-foot">
          {f?.footer1 && <div>{f.footer1}</div>}
          {f?.footer2 && <div>{f.footer2}</div>}
        </footer>
      )}
    </article>
  );
}

/** One A4 sheet. `slips` holds at most perPage(layout) entries; empty cells stay blank. */
export function SlipPage({
  layout,
  slips,
  ctx,
}: {
  layout: SlipLayout;
  slips: { voter: SlipVoter; serial: number }[];
  ctx: SlipContext;
}) {
  const spec = LAYOUT_SPEC[layout];
  return (
    <section
      className="vs-page"
      style={{ gridTemplateColumns: `repeat(${spec.cols}, 1fr)`, gridTemplateRows: `repeat(${spec.rows}, 1fr)` }}
    >
      {slips.map((s, i) => (
        <Slip key={i} voter={s.voter} serial={s.serial} ctx={ctx} compact={spec.compact} />
      ))}
    </section>
  );
}
