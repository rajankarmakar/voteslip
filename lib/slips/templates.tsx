// Slip templates (spec §11): HTML/CSS + the poster SVG, so the browser shapes Bangla
// correctly when printing. All user data renders as React text (never HTML). No hooks, so
// these work in server and client components alike.
import { Poster } from "@/components/Poster";
import type { ImageColor, PosterTexts } from "@/lib/poster/fields";
import { fmtDigits } from "@/lib/text";
import { LAYOUT_SPEC, type SlipLayout } from "./layout";
import { fmtSerial } from "./serial";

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

/** The format = the poster's texts + whether its photo and symbol print in colour. */
export type SlipFormat = PosterTexts & { imageColor?: ImageColor };

export type SlipContext = {
  candidate: SlipCandidate | null;
  format: SlipFormat | null;
  digits: "bn" | "en";
  wardNo: number | null;
  areaName: string | null;
};

function Line({ label, value, nowrap }: { label: string; value: string | null | undefined; nowrap?: boolean }) {
  if (!value) return null;
  return (
    <div>
      {label}: {nowrap ? <span className="vs-nowrap">{value}</span> : value}
    </div>
  );
}

/**
 * One voter slip: the campaign poster (same drawing as the format preview) on top,
 * the voter's details below. Without a format there is no poster, only the details.
 */
export function Slip({
  voter,
  serial,
  ctx,
  compact,
  uid,
}: {
  voter: SlipVoter;
  serial: number;
  ctx: SlipContext;
  compact: boolean;
  /** Unique on the page (the poster's SVG ids). */
  uid: string;
}) {
  const { candidate: c, format: f, digits } = ctx;
  const d = (v: string | number | null | undefined) => (v == null || v === "" ? null : fmtDigits(v, digits));
  const wardNo = voter.wardNo !== undefined ? voter.wardNo : ctx.wardNo;
  const areaName = voter.areaName !== undefined ? voter.areaName : ctx.areaName;
  const area = [wardNo != null ? `ওয়ার্ড ${d(String(wardNo).padStart(2, "0"))}` : null, areaName].filter(Boolean).join(", ");

  return (
    <article className={compact ? "vs-slip compact" : "vs-slip"}>
      {f && (
        <div className="vs-poster">
          <Poster
            texts={f}
            name={c?.name ?? null}
            photoUrl={c?.photoUrl ?? null}
            symbolUrl={c?.symbolUrl ?? null}
            imageColor={f.imageColor}
            uid={uid}
          />
        </div>
      )}
      <div className="vs-voter">
        <b className="vs-voter-name">
          ক্রমিক {fmtSerial(serial, digits)} · {voter.name ?? ""}
        </b>
        <Line label="ভোটার নং" value={d(voter.voterNo)} nowrap />
        <Line label="পিতা" value={voter.father} />
        <Line label="মাতা" value={voter.mother} />
        <Line label="ঠিকানা" value={voter.address} />
        {area && <div>{area}</div>}
      </div>
    </article>
  );
}

/** One A4 sheet. `slips` holds at most perPage(layout) entries; empty cells stay blank. */
export function SlipPage({
  layout,
  slips,
  ctx,
  page = 0,
}: {
  layout: SlipLayout;
  slips: { voter: SlipVoter; serial: number }[];
  ctx: SlipContext;
  /** Sheet index, so poster SVG ids stay unique across sheets on one page. */
  page?: number;
}) {
  const spec = LAYOUT_SPEC[layout];
  return (
    <section
      className="vs-page"
      style={{ gridTemplateColumns: `repeat(${spec.cols}, 1fr)`, gridTemplateRows: `repeat(${spec.rows}, 1fr)` }}
    >
      {slips.map((s, i) => (
        <Slip key={i} voter={s.voter} serial={s.serial} ctx={ctx} compact={spec.compact} uid={`${page}-${i}`} />
      ))}
    </section>
  );
}
