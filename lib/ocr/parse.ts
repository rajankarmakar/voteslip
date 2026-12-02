// Read the serial number of one voter box from its OCR text (spec §10 step 9).
//
// The voter's details are NEVER taken from OCR: the slip shows the government's own box, copied
// unchanged (lib/pdf/box-copy). OCR is used for exactly two checks: each box's printed serial
// (does the box order match the list order?) and the cover page's total. A box reads like this
// (invented example); only the leading "০০৭." matters here:
//   ০০৭. নাম: রহিম উদ্দিন
//   ভোটার নং: ১২৩৪৫৬৭৮৯০১২
//   …
// The rest of the recognised text is dropped in the browser: never sent, never stored.

import { toAsciiDigits } from "@/lib/text";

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

/**
 * The serial printed at the start of a box ("০০৭." before "নাম:"), or null if unreadable.
 * Reads the digits before the first "নাম" label (edit distance 0 for this short label).
 */
export function parseSerial(text: string): number | null {
  const lines = text
    .normalize("NFC")
    .split(/\r?\n/)
    .map((l) => l.replace(/[|]/g, " ").replace(/\s+/g, " ").trim())
    .filter(Boolean);
  for (const line of lines) {
    const hit = findLabel(line, "নাম");
    if (!hit) continue;
    const m = toAsciiDigits(line.slice(0, hit.start)).match(/(\d{1,6})/);
    const n = m ? Number(m[1]) : null;
    return n != null && n >= 1 ? n : null;
  }
  return null;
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
