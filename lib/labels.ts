// Bangla UI labels for enum values shared across screens.

export const DOC_STATUS_LABEL = {
  pending: { text: "আপলোড অসম্পূর্ণ", warn: true },
  uploaded: { text: "OCR বাকি", warn: true },
  processing: { text: "OCR চলছে", warn: true },
  ocr_done: { text: "যাচাই চলছে", warn: true },
  reviewed: { text: "যাচাই সম্পন্ন", warn: false },
} as const;

export const GENDER_LABEL = { male: "পুরুষ", female: "মহিলা" } as const;

const FIELD_LABEL: Record<string, string> = {
  name: "নাম",
  voterNo: "ভোটার নং",
  father: "পিতা",
  mother: "মাতা",
  profession: "পেশা",
  dob: "জন্ম তারিখ",
  address: "ঠিকানা",
};

/** OCR flag code → short Bangla reason for the review screen. */
export function reviewReasonLabel(code: string): string {
  if (code.startsWith("missing:")) {
    const fields = code.slice(8).split(",").map((f) => FIELD_LABEL[f] ?? f);
    return `${fields.join(", ")} পাওয়া যায়নি`;
  }
  const map: Record<string, string> = {
    name: "নাম পড়া যায়নি",
    voter_no: "ভোটার নং ঠিক নয়",
    voter_no_mixed_digits: "ভোটার নং সন্দেহজনক",
    dob: "জন্ম তারিখ ঠিক নয়",
    dob_mixed_digits: "জন্ম তারিখ সন্দেহজনক",
    serial: "ক্রমিক পড়া যায়নি",
    sequence: "ক্রমিক মিলছে না",
    low_confidence: "লেখা অস্পষ্ট",
    page_layout: "পাতার বিন্যাস সন্দেহজনক",
  };
  return map[code] ?? code;
}
