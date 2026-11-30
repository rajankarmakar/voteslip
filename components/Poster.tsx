// Campaign poster, drawn as one SVG on a fixed 1125×996 canvas measured from the client's
// reference poster. It scales without reflow, so the format-setup preview, every voter
// slip and the full-page print are the same drawing at different sizes (100% match).
// No hooks: works in server and client components. All user text is React text (escaped).
import {
  DEFAULT_CANDIDATE_NAME,
  leadWords,
  sloganLines,
  splitBracket,
  twoLines,
  type PosterTexts,
} from "@/lib/poster/fields";

export { POSTER_H, POSTER_W } from "@/lib/poster/size";
import { POSTER_H, POSTER_W } from "@/lib/poster/size";

// Palette sampled from the reference (it is a black-and-white print design).
const LIGHT = "#fbfbfb";
const MID = "#d9d9d9";
const DARK = "#808080";
const SHADOW = "#8f8f8f";

const HEAVY = "var(--font-poster), var(--font-hind-siliguri), sans-serif"; // Baloo Da 2
const BODY = "var(--font-hind-siliguri), sans-serif";

/**
 * All poster text is drawn this much smaller than the reference measurements, each line
 * scaled around its own visual centre, for more breathing room between lines.
 */
const TEXT_SCALE = 0.93;
/** Visual centre of a Bangla line, in em above the baseline (matra + body). */
const V_CENTER = 0.35;
/** SVG transform that shrinks a line by TEXT_SCALE around its anchor point (x, visual centre). */
const shrink = (x: number, y: number, size: number) => {
  const c = size * V_CENTER;
  return `translate(${x} ${y - c}) scale(${TEXT_SCALE}) translate(0 ${c})`;
};

// Average advance per grapheme, in em, calibrated in Chrome on the default texts.
const ADVANCE = { heavy: 0.76, body: 0.73 } as const;

const graphemes = (s: string) => {
  let n = 0;
  for (const { segment } of new Intl.Segmenter("bn", { granularity: "grapheme" }).segment(s)) n += /\s/.test(segment) ? 0.45 : 1;
  return n;
};

/**
 * Text that might be longer than its slot is squeezed to fit (SVG textLength) instead of
 * overflowing. Deterministic from the text alone, so preview and print always agree.
 */
function fit(parts: { text: string; size: number; font: keyof typeof ADVANCE }[], maxWidth: number, sx = 1) {
  const est = parts.reduce((w, p) => w + graphemes(p.text) * p.size * ADVANCE[p.font], 0);
  // textLength is in the element's own (unstretched) units.
  return est > maxWidth ? { textLength: maxWidth / sx, lengthAdjust: "spacingAndGlyphs" as const } : {};
}

function Line(props: {
  x: number;
  y: number;
  text: string;
  size: number;
  font: keyof typeof ADVANCE;
  weight: number;
  maxWidth: number;
  /** Horizontal stretch so our font matches the reference typeface's width. */
  sx?: number;
  anchor?: "start" | "middle" | "end";
  fill?: string;
  slot: string;
}) {
  if (!props.text) return null;
  const sx = props.sx ?? 1;
  return (
    <text
      data-slot={props.slot}
      x={0}
      y={0}
      transform={`${shrink(props.x, props.y, props.size)} scale(${sx} 1)`}
      fontSize={props.size}
      fontWeight={props.weight}
      fill={props.fill ?? "#000"}
      textAnchor={props.anchor ?? "middle"}
      style={{ fontFamily: props.font === "heavy" ? HEAVY : BODY }}
      {...fit([{ text: props.text, size: props.size * sx, font: props.font }], props.maxWidth / TEXT_SCALE, sx)}
    >
      {props.text}
    </text>
  );
}

export type PosterProps = {
  texts: PosterTexts;
  /** Candidate name from প্রার্থী সেটআপ; null shows the sample name. */
  name: string | null;
  /** Short-lived presigned URLs; null shows a placeholder. */
  photoUrl: string | null;
  symbolUrl: string | null;
  /** Unique per poster on a page (SVG ids for mask/clip/filter). */
  uid: string;
  className?: string;
};

export function Poster({ texts, name, photoUrl, symbolUrl, uid, className }: PosterProps) {
  const id = (s: string) => `p-${uid}-${s}`;
  const url = (s: string) => `url(#${id(s)})`;

  const [candidacyMain, candidacyTail] = splitBracket(texts.candidacy);
  const [ctaBig, ctaRest] = leadWords(texts.callToAction);
  const [leftTop, leftBottom] = twoLines(texts.symbolLeft);
  const [rightTop, rightBottom] = twoLines(texts.symbolRight);
  const [badgeTop, badgeBottom] = twoLines(texts.badge);
  const slogan = sloganLines(texts.slogan);
  const sloganX = [192, 220, 258];
  const sloganY = [320, 378, 437];
  const displayName = name?.trim() || DEFAULT_CANDIDATE_NAME;

  return (
    <svg
      viewBox={`0 0 ${POSTER_W} ${POSTER_H}`}
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      role="img"
      aria-label={`${texts.postTitle ?? ""} পদপ্রার্থী ${displayName} এর পোস্টার`}
      style={{ display: "block", width: "100%", height: "auto" }}
    >
      <defs>
        <filter id={id("gray")} colorInterpolationFilters="sRGB">
          <feColorMatrix type="saturate" values="0" />
        </filter>
        <filter id={id("feather")} x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="22" />
        </filter>
        {/* Photo fades into the background on the left, top and right, like the reference. */}
        <mask id={id("photoMask")} maskUnits="userSpaceOnUse" x="600" y="240" width="525" height="460">
          <rect x="672" y="300" width="408" height="420" fill="#fff" filter={url("feather")} />
        </mask>
        <clipPath id={id("ellipse")}>
          <ellipse cx="338" cy="598" rx="176" ry="70" />
        </clipPath>
      </defs>

      {/* Background: mid grey with the white "V" (rounded tip) and the bands. */}
      <rect width={POSTER_W} height={POSTER_H} fill={MID} />
      <path d="M0 0 H1125 V52 L600 430 Q563 457 526 430 L0 54 Z" fill={LIGHT} />

      {/* Candidate photo (or a placeholder silhouette), greyscale, feathered. */}
      <g mask={url("photoMask")}>
        {photoUrl ? (
          <image
            href={photoUrl}
            x="660"
            y="280"
            width="430"
            height="410"
            preserveAspectRatio="xMidYMin slice"
            filter={url("gray")}
          />
        ) : (
          <g fill="#a9a9a9">
            <rect x="660" y="280" width="430" height="410" fill="#cfcfcf" />
            <circle cx="875" cy="420" r="92" />
            <path d="M700 690 C705 560 790 520 875 520 C960 520 1045 560 1050 690 Z" />
            <text x="830" y="610" textAnchor="middle" fontSize="30" fill="#fff" style={{ fontFamily: BODY }}>
              প্রার্থীর ছবি
            </text>
          </g>
        )}
      </g>

      <rect y="686" width={POSTER_W} height="110" fill="#000" />
      <rect y="815" width={POSTER_W} height="91" fill={LIGHT} />
      <path d="M612 955 H1125 V996 H362 Z" fill={DARK} />

      {/* Top lines */}
      <Line x={542} y={39} text={texts.line1 ?? ""} slot="line1" size={21.7} sx={1.42} font="body" weight={600} maxWidth={760} />
      <Line x={570} y={106} text={texts.line2 ?? ""} slot="line2" size={54} sx={1.05} font="body" weight={700} maxWidth={1000} />

      {/* Post title with its grey drop shadow */}
      {texts.postTitle && (
        <g style={{ fontFamily: HEAVY }} fontSize="138" fontWeight="800" textAnchor="middle">
          <text x={0} y={0} transform={`${shrink(549, 227, 138)} scale(0.888 1)`} fill={SHADOW} {...fit([{ text: texts.postTitle, size: 138 * 0.888, font: "heavy" }], 860 / TEXT_SCALE, 0.888)}>
            {texts.postTitle}
          </text>
          <text data-slot="postTitle" x={0} y={0} transform={`${shrink(542, 221, 138)} scale(0.888 1)`} fill="#000" {...fit([{ text: texts.postTitle, size: 138 * 0.888, font: "heavy" }], 860 / TEXT_SCALE, 0.888)}>
            {texts.postTitle}
          </text>
        </g>
      )}

      {/* "পদপ্রার্থী (স্বতন্ত্র)": bracketed tail smaller */}
      {(candidacyMain || candidacyTail) && (
        <text
          x={0}
          y={0}
          transform={shrink(545, 296, 58)}
          textAnchor="middle"
          style={{ fontFamily: HEAVY }}
          fontWeight="800"
          {...fit(
            [
              { text: candidacyMain, size: 58, font: "heavy" },
              { text: ` ${candidacyTail}`, size: 44, font: "body" },
            ],
            560 / TEXT_SCALE,
          )}
        >
          <tspan data-slot="candidacyMain" fontSize="58">{candidacyMain}</tspan>
          {candidacyTail && (
            <tspan data-slot="candidacyTail" fontSize="44" fontWeight="600" dx="6" style={{ fontFamily: BODY }}>
              {candidacyTail}
            </tspan>
          )}
        </text>
      )}

      {/* Slogan: up to three lines on the left */}
      {slogan.map((l, i) => (
        <Line key={i} x={sloganX[i]} y={sloganY[i]} text={l} slot={`slogan${i + 1}`} size={42} sx={1.09} font="body" weight={600} maxWidth={440} />
      ))}

      {/* Symbol in its ellipse, with the two short texts either side */}
      <ellipse cx="338" cy="598" rx="181" ry="76" fill="#fff" stroke="#000" strokeWidth="10" />
      {symbolUrl ? (
        <image
          href={symbolUrl}
          x="182"
          y="532"
          width="312"
          height="132"
          preserveAspectRatio="xMidYMid meet"
          clipPath={url("ellipse")}
          filter={url("gray")}
        />
      ) : (
        <text x="338" y="612" textAnchor="middle" fontSize="38" fill="#9a9a9a" style={{ fontFamily: BODY }}>
          প্রতীকের ছবি
        </text>
      )}
      <Line x={29} y={572} text={leftTop} slot="symLeft1" size={44} font="body" weight={600} maxWidth={140} anchor="start" />
      <Line x={29} y={628} text={leftBottom} slot="symLeft2" size={42} sx={0.95} font="body" weight={600} maxWidth={140} anchor="start" />
      <Line x={594} y={570} text={rightTop} slot="symRight1" size={46} sx={1.2} font="body" weight={600} maxWidth={115} />
      <Line x={600} y={629} text={rightBottom} slot="symRight2" size={48} sx={1.2} font="body" weight={600} maxWidth={115} />

      {/* Candidate name: white on the black band */}
      {/* Centred in the open part of the band, left of the "ভাই কে" circle (x 0–858); stays centred for any length. */}
      <Line x={428} y={779} text={displayName} slot="name" size={108} sx={0.86} font="heavy" weight={800} maxWidth={800} fill="#fff" />

      {/* "ভাই কে" badge */}
      <circle cx="967" cy="718" r="104" fill="#fff" stroke="#000" strokeWidth="9" />
      {/* Both words centred on the circle (967, 718); x/y offsets compensate for the glyphs' side bearings. */}
      <Line x={967.5} y={705} text={badgeTop} slot="badge1" size={64} sx={1.3} font="body" weight={500} maxWidth={165} />
      <Line x={964.5} y={786} text={badgeBottom} slot="badge2" size={58} sx={1.5} font="body" weight={500} maxWidth={150} />

      {/* Call to action: first two words large */}
      {(ctaBig || ctaRest) && (
        <text
          x={0}
          y={0}
          transform={`${shrink(544, 886, 88)} scale(1.033 1)`}
          textAnchor="middle"
          style={{ fontFamily: HEAVY }}
          {...fit(
            [
              { text: ctaBig, size: 88 * 1.033, font: "heavy" },
              { text: ` ${ctaRest}`, size: 60 * 1.033, font: "body" },
            ],
            1060 / TEXT_SCALE,
            1.033,
          )}
        >
          <tspan data-slot="ctaBig" fontSize="88" fontWeight="800">
            {ctaBig}
          </tspan>
          {ctaRest && (
            <tspan data-slot="ctaRest" fontSize="60" fontWeight="600" dx="17" style={{ fontFamily: BODY }}>
              {ctaRest}
            </tspan>
          )}
        </text>
      )}

      {/* Footer on the dark slanted strip */}
      {/* Vertically centred in the dark strip (y 955–996). */}
      <Line x={1101} y={983.5} text={texts.footer ?? ""} slot="footer" size={20.8} sx={1.34} font="body" weight={700} maxWidth={541} anchor="end" fill="#fff" />
    </svg>
  );
}
