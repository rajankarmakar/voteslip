import type { DocStatus } from "@/lib/labels";

// Where "open this list" should go, by document status.
export function documentHref(id: string, status: DocStatus): string | null {
  if (status === "pending") return null; // incomplete upload: nothing to open
  // not scanned yet, scanning, or failed (shows why; can scan again)
  if (status === "uploaded" || status === "processing" || status === "failed") return `/documents/${id}/process`;
  return `/documents/${id}/details`; // ready: slip text, poster and QR (slips come from the home screen later)
}
