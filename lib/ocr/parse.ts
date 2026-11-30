// Parse the OCR text of one voter box into fields (spec §10 steps 8-9).
//
// A box reads (Bangla digits, labels may be misread by one character). Invented example:
//   ০০৭. নাম: রহিম উদ্দিন
//   ভোটার নং: ১২৩৪৫৬৭৮৯০১২
//   পিতা: করিম উদ্দিন
//   মাতা: সালমা খাতুন
//   পেশা: কৃষক,জন্ম তারিখ:০৫/১১/১৯৮০
//   ঠিকানা: পূর্বপাড়া, নতুনগ্রাম, সদর,
//   জেলা শহর                                   <- address may wrap
// The parser is pure and runs in the browser; the server re-validates everything.

import { cleanText, toAsciiDigits } from "@/lib/text";

export type ParsedVoter = {
  serialNo: number | null;
  name: string | null;
  voterNo: string | null; // ASCII digits
  father: string | null;
  mother: string | null;
  profession: string | null;
  dob: string | null; // ISO yyyy-mm-dd
  address: string | null;
  issues: string[]; // why this needs review; empty = looks fine
};

export type ParseOptions = {
  voterNoLengths?: number[]; // the sample uses 13; allow 10-17 by default (spec §10)
};

type Label = "name" | "voterNo" | "father" | "mother" | "profession" | "dob" | "address";

const LABELS: Record<Label, string[]> = {
  name: ["নাম"],
  voterNo: ["ভোটার নং", "ভোটার নম্বর"],
  father: ["পিতা", "স্বামী"],
  mother: ["মাতা"],
  profession: ["পেশা"],
  dob: ["জন্ম তারিখ"],
  address: ["ঠিকানা"],
};

/** Levenshtein distance on code points (Bangla vowel signs are separate code points). */
function editDistance(a: string, b: string): number {
  const x = [...a];
  const y = [...b];
  const d = Array.from({ length: x.length + 1 }, (_, i) => [i, ...Array(y.length).fill(0)]);
  for (let j = 1; j <= y.length; j++) d[0][j] = j;
  for (let i = 1; i <= x.length; i++) {
    for (let j = 1; j <= y.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
    }
  }
  return d[x.length][y.length];
}

/**
 * Find "<label>:" in a line, allowing edit distance 1 on the label (spec §10 step 8)
 * and a misread colon (":" "ঃ" ";" or missing).
 */
function findLabel(line: string, label: string): { start: number; valueStart: number } | null {
  const want = [...label].length;
  const chars = [...line];
  for (let i = 0; i < chars.length; i++) {
    for (const len of [want, want - 1, want + 1]) {
      if (len < 2 || i + len > chars.length) continue;
      const candidate = chars.slice(i, i + len).join("");
      if (editDistance(candidate, label) > (want >= 4 ? 1 : 0)) continue;
      // must be followed by a colon-like char (or whitespace + value)
      let j = i + len;
      while (j < chars.length && chars[j] === " ") j++;
      if (j < chars.length && /[:ঃ;：]/.test(chars[j])) {
        const valueStart = chars.slice(0, j + 1).join("").length;
        return { start: chars.slice(0, i).join("").length, valueStart };
      }
    }
  }
  return null;
}

const clean = (s: string | undefined | null) => {
  const v = cleanText((s ?? "").replace(/^[\s:ঃ;,.।-]+|[\s,;।-]+$/g, ""));
  return v.length ? v : null;
};

function parseDate(raw: string | null): string | null {
  if (!raw) return null;
  const m = toAsciiDigits(raw).match(/(\d{1,2})\s*[/.\-]\s*(\d{1,2})\s*[/.\-]\s*(\d{4})/);
  if (!m) return null;
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (y < 1900 || y > new Date().getUTCFullYear() || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return null;
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export function parseVoterBox(text: string, opts: ParseOptions = {}): ParsedVoter {
  const voterNoLengths = opts.voterNoLengths ?? [10, 11, 12, 13, 14, 15, 16, 17];
  const lines = text
    .normalize("NFC")
    .split(/\r?\n/)
    .map((l) => l.replace(/[|]/g, " ").replace(/\s+/g, " ").trim())
    .filter(Boolean);

  // Locate each label: which line, where its value starts.
  type Hit = { label: Label; line: number; start: number; valueStart: number };
  const hits: Hit[] = [];
  lines.forEach((line, li) => {
    for (const label of Object.keys(LABELS) as Label[]) {
      if (hits.some((h) => h.label === label)) continue;
      for (const variant of LABELS[label]) {
        const f = findLabel(line, variant);
        if (f) {
          hits.push({ label, line: li, ...f });
          break;
        }
      }
    }
  });
  hits.sort((a, b) => a.line - b.line || a.start - b.start);

  // Value of a label = text after it up to the next label on the same line (or end of line).
  // The address (last label) also takes the following lines that hold no label (wrap).
  const value = (label: Label): string | null => {
    const i = hits.findIndex((h) => h.label === label);
    if (i < 0) return null;
    const h = hits[i];
    const next = hits[i + 1];
    const line = lines[h.line];
    let v = next && next.line === h.line ? line.slice(h.valueStart, next.start) : line.slice(h.valueStart);
    if (label === "address") {
      for (let k = h.line + 1; k < lines.length && !hits.some((x) => x.line === k); k++) v += " " + lines[k];
    }
    return clean(v);
  };

  // Serial: digits before "নাম" on the first line, e.g. "০০১."
  const first = hits.find((h) => h.label === "name");
  const serialSource = first ? lines[first.line].slice(0, first.start) : (lines[0] ?? "");
  const serialMatch = toAsciiDigits(serialSource).match(/(\d{1,6})/);
  const serialNo = serialMatch ? Number(serialMatch[1]) : null;

  const voterNoRaw = value("voterNo");
  const voterNoDigits = voterNoRaw ? toAsciiDigits(voterNoRaw).replace(/\D/g, "") : "";
  const voterNo = voterNoDigits.length ? voterNoDigits : null;

  const dobRaw = value("dob");
  const dob = parseDate(dobRaw);

  const result: ParsedVoter = {
    serialNo,
    name: value("name"),
    voterNo,
    father: value("father"),
    mother: value("mother"),
    profession: value("profession"),
    dob,
    address: value("address"),
    issues: [],
  };

  // ---- flags (spec §10 step 9)
  // A Latin digit inside a Bangla number is an OCR slip (e.g. "2৮" for "০৮") that would
  // otherwise pass validation as a different, valid value.
  const mixed = (raw: string | null) => !!raw && /[০-৯]/.test(raw) && /[0-9]/.test(raw);
  const missing = (Object.keys(LABELS) as Label[]).filter((l) => !hits.some((h) => h.label === l));
  if (missing.length) result.issues.push(`missing:${missing.join(",")}`);
  if (serialNo == null || serialNo < 1) result.issues.push("serial");
  if (!result.name) result.issues.push("name");
  if (!voterNo || !voterNoLengths.includes(voterNo.length)) result.issues.push("voter_no");
  if (dobRaw && !dob) result.issues.push("dob");
  if (mixed(voterNoRaw)) result.issues.push("voter_no_mixed_digits");
  if (mixed(dobRaw)) result.issues.push("dob_mixed_digits");
  return result;
}

/** Flag serials that don't follow on from the previous box (spec §10 step 9). */
export function checkSequence(voters: { serialNo: number | null; issues: string[] }[], startAfter = 0) {
  let prev = startAfter;
  for (const v of voters) {
    if (v.serialNo == null) {
      prev += 1;
      continue;
    }
    if (v.serialNo !== prev + 1) v.issues.push("sequence");
    prev = v.serialNo;
  }
}

/** Expected total from the cover page text, e.g. "মোট পুরুষ ভোটার সংখ্যা ৬৬". */
export function parseExpectedCount(coverText: string): number | null {
  const t = toAsciiDigits(coverText.normalize("NFC")).replace(/\s+/g, " ");
  const m = t.match(/মোট\s*(?:পুরুষ|মহিলা|হিজড়া)\s*ভোটার\s*সংখ্যা\s*[:ঃ]?\s*(\d{1,6})/);
  return m ? Number(m[1]) : null;
}

/** Serials that should exist (1..expected) but were not found. */
export function missingSerials(found: number[], expected: number): number[] {
  const have = new Set(found);
  const out: number[] = [];
  for (let i = 1; i <= expected; i++) if (!have.has(i)) out.push(i);
  return out;
}
