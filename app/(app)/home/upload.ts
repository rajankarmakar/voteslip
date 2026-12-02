// Browser uploads for the home screen: the voter list PDF and a list's poster, both into the
// gallery (migration 0016). The server hands out a presigned PUT, then checks the stored bytes
// itself (/api/uploads/*). A file the user already has is not uploaded again.
import { MAX_PDF_BYTES, sniff } from "@/lib/files";
import { POSTER_MAX_SIDE, reencodeImage, type ReencodeError } from "@/lib/reencode";
import { createListAction, setPosterAction } from "../actions";

export const UPLOAD_ERRORS: Record<string, string> = {
  invalid_file: "ফাইলটি সঠিক নয়।",
  rate_limited: "অনেকবার আপলোড হয়েছে। কিছুক্ষণ পরে চেষ্টা করুন।",
  invalid_request: "তথ্য সঠিক নয়। আবার দেখুন।",
  unauthorized: "আবার লগইন করুন।",
  not_found: "ফাইলটি পাওয়া যায়নি। আবার আপলোড করুন।",
};

export const PICK_ERRORS: Record<ReencodeError, string> = {
  unsupported: "শুধু JPG, PNG বা WebP ছবি দিন।",
  too_large: "ছবিটি অনেক বড়।",
  decode_failed: "ছবিটি পড়া যায়নি।",
};

export const uploadError = (e: unknown) => UPLOAD_ERRORS[e instanceof Error ? e.message : ""] ?? "আপলোড ব্যর্থ হয়েছে। আবার চেষ্টা করুন।";

export async function postJson(url: string, body: unknown) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof data?.error === "string" ? data.error : "server_error");
  return data;
}

async function sha256Hex(file: Blob): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** PUT with upload progress (fetch has no upload progress events); `signal` cancels it. */
function putWithProgress(url: string, body: Blob, headers: Record<string, string>, onPct: (n: number) => void, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(new Error("cancelled"));
    const xhr = new XMLHttpRequest();
    signal?.addEventListener("abort", () => xhr.abort(), { once: true });
    xhr.onabort = () => reject(new Error("cancelled"));
    xhr.open("PUT", url);
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => e.lengthComputable && onPct(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error("upload_failed")));
    xhr.onerror = () => reject(new Error("upload_failed"));
    xhr.send(body);
  });
}

/**
 * Put one file into the gallery. When the user already has the same bytes, nothing is
 * uploaded and the stored file's id comes back (`reused`).
 */
async function storeFile(
  kind: "pdf" | "image",
  file: Blob,
  fileName: string | undefined,
  onPct: (n: number) => void = () => {},
  signal?: AbortSignal,
): Promise<{ fileId: string; reused: boolean }> {
  const contentType = kind === "pdf" ? "application/pdf" : "image/jpeg";
  const init = await postJson("/api/uploads/init", { kind, contentType, size: file.size, sha256: await sha256Hex(file), fileName });
  if (init.reused) {
    onPct(100);
    return { fileId: init.fileId as string, reused: true };
  }
  await putWithProgress(init.uploadUrl, file, init.headers, onPct, signal);
  const done = await postJson("/api/uploads/complete", { fileId: init.fileId });
  return { fileId: done.fileId as string, reused: false };
}

const uploadFile = async (kind: "pdf" | "image", file: Blob, fileName: string | undefined, onPct?: (n: number) => void) =>
  (await storeFile(kind, file, fileName, onPct)).fileId;

export type GalleryUpload = { ok: true; kind: "pdf" | "image"; reused: boolean } | { ok: false; message: string };

/**
 * The media page: put one picked or dropped file into the gallery, without making a list.
 * A PDF (up to 25 MB) goes as it is; a JPG, PNG or WebP image is re-encoded first, like a poster.
 */
export async function uploadToGallery(file: File, onPct: (n: number) => void, signal?: AbortSignal): Promise<GalleryUpload> {
  const type = sniff(new Uint8Array(await file.slice(0, 12).arrayBuffer()));
  try {
    if (type === "pdf") {
      if (file.size > MAX_PDF_BYTES) return { ok: false, message: "পিডিএফ ২৫ MB-এর বেশি।" };
      const r = await storeFile("pdf", file, file.name, onPct, signal);
      return { ok: true, kind: "pdf", reused: r.reused };
    }
    if (type === "jpeg" || type === "png" || type === "webp") {
      const img = await preparePoster(file);
      if (!img.ok) return { ok: false, message: img.message };
      if (signal?.aborted) throw new Error("cancelled");
      const r = await storeFile("image", img.blob, file.name, onPct, signal);
      return { ok: true, kind: "image", reused: r.reused };
    }
    return { ok: false, message: "শুধু পিডিএফ বা JPG, PNG, WebP ছবি দিন।" };
  } catch (e) {
    if (e instanceof Error && e.message === "cancelled") throw e;
    return { ok: false, message: uploadError(e) };
  }
}

export type NewListResult = { documentId: string; scanned: { found: number; expected: number | null } | null };

/** Make a list from a gallery PDF; `scanned` when an earlier check of that PDF was copied. */
export async function listFromFile(fileId: string, gender: "male" | "female", fileName: string | null): Promise<NewListResult> {
  const r = await createListAction({ fileId, gender, ...(fileName ? { fileName } : {}) });
  if (!r.ok) throw new Error(r.error);
  return { documentId: r.documentId, scanned: r.scanned };
}

/** Upload one voter list PDF into the gallery and make a list of it. */
export async function uploadListPdf(file: File, gender: "male" | "female", onPct: (n: number) => void): Promise<NewListResult> {
  const fileId = await uploadFile("pdf", file, file.name, onPct);
  return listFromFile(fileId, gender, file.name);
}

/** Re-encode a picked image to JPEG in the browser (strips metadata, caps the size). */
export async function preparePoster(file: File): Promise<{ ok: true; blob: Blob } | { ok: false; message: string }> {
  const r = await reencodeImage(file, POSTER_MAX_SIDE);
  return r.ok ? { ok: true, blob: r.blob } : { ok: false, message: PICK_ERRORS[r.error] };
}

/** Upload a prepared poster into the gallery and set it as one list's poster. */
export async function uploadPoster(documentId: string, blob: Blob, fileName?: string) {
  const fileId = await uploadFile("image", blob, fileName);
  const r = await setPosterAction({ documentId, fileId });
  if (!r.ok) throw new Error("server_error");
}
