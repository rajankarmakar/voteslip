// Bangla UI labels for enum values shared across screens.

export const DOC_STATUS_LABEL = {
  pending: { text: "আপলোড অসম্পূর্ণ", warn: true },
  uploaded: { text: "OCR বাকি", warn: true },
  processing: { text: "OCR চলছে", warn: true },
  ocr_done: { text: "যাচাই চলছে", warn: true },
  reviewed: { text: "যাচাই সম্পন্ন", warn: false },
} as const;

export const GENDER_LABEL = { male: "পুরুষ", female: "মহিলা" } as const;
