// Bangla UI labels for enum values shared across screens.

export const DOC_STATUS_LABEL = {
  pending: { text: "আপলোড অসম্পূর্ণ", warn: true },
  uploaded: { text: "বক্স খোঁজা বাকি", warn: true },
  processing: { text: "বক্স খোঁজা চলছে", warn: true },
  ocr_done: { text: "প্রস্তুত", warn: false },
  reviewed: { text: "প্রস্তুত", warn: false }, // retired status (migration 0012)
  failed: { text: "সমস্যা", warn: true },
} as const;

export type DocStatus = keyof typeof DOC_STATUS_LABEL;

export const GENDER_LABEL = { male: "পুরুষ", female: "মহিলা" } as const;
