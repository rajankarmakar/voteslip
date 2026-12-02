// Text helpers shared by client and server (spec §7 "Input validation").

const BN_DIGITS = "০১২৩৪৫৬৭৮৯";

/** 123 -> ১২৩ */
export function toBnDigits(value: string | number): string {
  return String(value).replace(/[0-9]/g, (d) => BN_DIGITS[Number(d)]);
}

/** ১২৩ -> 123 (also accepts already-ASCII digits) */
export function toAsciiDigits(value: string): string {
  return value.replace(/[০-৯]/g, (d) => String(BN_DIGITS.indexOf(d)));
}

/** Format a number with the user's digit preference. */
export function fmtDigits(value: string | number, digits: "bn" | "en"): string {
  return digits === "bn" ? toBnDigits(value) : String(value);
}

// C0/C1 controls (except \t \n \r), zero-width space, line/paragraph separators, BOM.
const CONTROL_CHARS = new RegExp("[\\u0000-\\u0008\\u000B\\u000C\\u000E-\\u001F\\u007F-\\u009F\\u200B\\u2028\\u2029\\uFEFF]", "g");

/**
 * Normalize user/OCR text before validation and storage:
 * Unicode NFC, strip control chars (keep \n and \t), collapse inner spaces, trim.
 */
export function cleanText(value: string): string {
  return value
    .normalize("NFC")
    .replace(CONTROL_CHARS, "")
    .replace(/[ \t]+/g, " ")
    .trim();
}

const GROUPING = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });

/** 1840 -> "১,৮৪০" (bn) or "1,840" (en). Lakh grouping like bn-BD; same output on every runtime. */
export function fmtNumber(value: number, digits: "bn" | "en" = "bn"): string {
  const s = GROUPING.format(value);
  return digits === "bn" ? toBnDigits(s) : s;
}

/** A file size for people: "7.9 MB" from 1 MB up, else whole KB (at least 1). */
export function fmtBytes(bytes: number | null, digits: "bn" | "en" = "bn"): string | null {
  if (bytes == null) return null;
  return bytes >= 1048576 ? `${fmtDigits((bytes / 1048576).toFixed(1), digits)} MB` : `${fmtNumber(Math.max(1, Math.round(bytes / 1024)), digits)} KB`;
}
