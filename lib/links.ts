// Where "open this list" should go, by document status.
export function documentHref(id: string, status: "pending" | "uploaded" | "processing" | "ocr_done" | "reviewed"): string | null {
  if (status === "pending") return null; // incomplete upload: nothing to open
  if (status === "uploaded" || status === "processing") return `/documents/${id}/process`;
  return `/documents/${id}/review`;
}
