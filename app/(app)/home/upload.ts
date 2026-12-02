// Browser uploads for the home screen: the voter list PDF and a list's poster.
// The server hands out a presigned PUT, then checks the stored bytes itself (/api/uploads/*).
import { POSTER_MAX_SIDE, reencodeImage, type ReencodeError } from "@/lib/reencode";

export const UPLOAD_ERRORS: Record<string, string> = {
  invalid_file: "ফাইলটি সঠিক নয়।",
  rate_limited: "অনেকবার আপলোড হয়েছে। কিছুক্ষণ পরে চেষ্টা করুন।",
  invalid_request: "তথ্য সঠিক নয়। আবার দেখুন।",
  unauthorized: "আবার লগইন করুন।",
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

async function sha256Hex(file: File): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** PUT with upload progress (fetch has no upload progress events). */
function putWithProgress(url: string, body: Blob, headers: Record<string, string>, onPct: (n: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => e.lengthComputable && onPct(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error("upload_failed")));
    xhr.onerror = () => reject(new Error("upload_failed"));
    xhr.send(body);
  });
}

/** Upload one voter list PDF; returns the new list's id. */
export async function uploadListPdf(file: File, gender: "male" | "female", onPct: (n: number) => void): Promise<string> {
  const init = await postJson("/api/uploads/init", {
    contentType: "application/pdf",
    size: file.size,
    sha256: await sha256Hex(file),
    fileName: file.name,
    gender,
  });
  await putWithProgress(init.uploadUrl, file, init.headers, onPct);
  await postJson("/api/uploads/complete", { documentId: init.documentId });
  return init.documentId as string;
}

/** Re-encode a picked image to JPEG in the browser (strips metadata, caps the size). */
export async function preparePoster(file: File): Promise<{ ok: true; blob: Blob } | { ok: false; message: string }> {
  const r = await reencodeImage(file, POSTER_MAX_SIDE);
  return r.ok ? { ok: true, blob: r.blob } : { ok: false, message: PICK_ERRORS[r.error] };
}

/** Upload a prepared poster to one list (replaces its old one). */
export async function uploadPoster(documentId: string, blob: Blob) {
  const init = await postJson("/api/uploads/init", { kind: "poster", documentId, contentType: "image/jpeg", size: blob.size });
  const put = await fetch(init.uploadUrl, { method: "PUT", body: blob, headers: init.headers });
  if (!put.ok) throw new Error("upload_failed");
  await postJson("/api/uploads/complete", { uploadId: init.uploadId });
}
