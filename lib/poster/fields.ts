// Campaign poster texts (formats): the only parts of the poster a user can change.
// Name, photo and symbol come from the candidate (প্রার্থী সেটআপ). Defaults are the client's sample.

export const POSTER_FIELDS = [
  { key: "line1", label: "উপরের লাইন", max: 80, default: "বিসমিল্লাহির রাহমানির রাহিম" },
  { key: "line2", label: "নির্বাচনের লাইন", max: 100, default: "আসন্ন ০১ নং ইউনিয়ন পরিষদ নির্বাচনে" },
  { key: "postTitle", label: "পদের নাম (বড় লেখা)", max: 40, default: "চেয়ারম্যান" },
  {
    key: "candidacy",
    label: "পদপ্রার্থী লাইন",
    max: 60,
    default: "পদপ্রার্থী (স্বতন্ত্র)",
    hint: "বন্ধনীর ভেতরের অংশ ছোট করে ছাপা হবে",
  },
  {
    key: "slogan",
    label: "স্লোগান",
    max: 150,
    default: "মাদক,\nসন্ত্রাস, চাঁদাবাজ ও\nসন্ত্রাস মুক্ত সমাজ গড়তে",
    multiline: true,
    hint: "সর্বোচ্চ ৩ লাইন",
  },
  { key: "symbolLeft", label: "প্রতীকের বাম পাশে", max: 30, default: "মাছ, মার্কায়", hint: "প্রথম শব্দ উপরে, বাকিটা নিচে" },
  { key: "symbolRight", label: "প্রতীকের ডান পাশে", max: 30, default: "ভোট দিন", hint: "প্রথম শব্দ উপরে, বাকিটা নিচে" },
  { key: "badge", label: "বৃত্তের লেখা", max: 20, default: "ভাই কে", hint: "প্রথম শব্দ উপরে, বাকিটা নিচে" },
  {
    key: "callToAction",
    label: "নিচের বড় লাইন",
    max: 80,
    default: "মাছ মার্কায় ভোট দিয়ে জয় যুক্ত করুন",
    hint: "প্রথম দুই শব্দ বড় করে ছাপা হবে",
  },
  { key: "footer", label: "প্রচারে", max: 80, default: "প্রচারে: ০১ নং আসনের সর্বস্তরের জনগণ" },
] as const;

export type PosterField = (typeof POSTER_FIELDS)[number]["key"];

/** Candidate photo + symbol: black & white (the reference poster) or in colour. */
export const IMAGE_COLORS = ["bw", "color"] as const;
export type ImageColor = (typeof IMAGE_COLORS)[number];
export type PosterTexts = Record<PosterField, string | null>;

/** Shown when no candidate is chosen yet (the real name comes from প্রার্থী সেটআপ). */
export const DEFAULT_CANDIDATE_NAME = "জনাব, হাসনাত জমান";

export const DEFAULT_POSTER_TEXTS = Object.fromEntries(POSTER_FIELDS.map((f) => [f.key, f.default])) as Record<
  PosterField,
  string
>;

/** "ভাই কে" → ["ভাই", "কে"]: first word on top, the rest below. */
export function twoLines(s: string | null): [string, string] {
  const t = (s ?? "").trim();
  const i = t.search(/\s/);
  return i < 0 ? [t, ""] : [t.slice(0, i), t.slice(i + 1).trim()];
}

/** "মাছ মার্কায় ভোট দিয়ে…" → ["মাছ মার্কায়", "ভোট দিয়ে…"]: the first `n` words are printed large. */
export function leadWords(s: string | null, n = 2): [string, string] {
  const words = (s ?? "").trim().split(/\s+/).filter(Boolean);
  return [words.slice(0, n).join(" "), words.slice(n).join(" ")];
}

/** "পদপ্রার্থী (স্বতন্ত্র)" → ["পদপ্রার্থী", "(স্বতন্ত্র)"]: the bracketed tail is printed small. */
export function splitBracket(s: string | null): [string, string] {
  const t = (s ?? "").trim();
  const m = t.match(/^(.*?)\s*(\([^()]*\))\s*$/);
  return m ? [m[1], m[2]] : [t, ""];
}

export function sloganLines(s: string | null): string[] {
  return (s ?? "").split(/\r?\n/).map((l) => l.trim()).slice(0, 3);
}
