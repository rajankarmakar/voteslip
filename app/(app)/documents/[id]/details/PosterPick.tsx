"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { POSTER_MAX_SIDE, reencodeImage, type ReencodeError } from "@/lib/reencode";
import { removePosterAction } from "./actions";

const PICK_ERRORS: Record<ReencodeError, string> = {
  unsupported: "শুধু JPG, PNG বা WebP ছবি দিন।",
  too_large: "ছবিটি অনেক বড়।",
  decode_failed: "ছবিটি পড়া যায়নি।",
};

const UPLOAD_ERRORS: Record<string, string> = {
  invalid_file: "ছবিটি সঠিক নয়।",
  rate_limited: "অনেকবার আপলোড হয়েছে। কিছুক্ষণ পরে চেষ্টা করুন।",
  unauthorized: "আবার লগইন করুন।",
};

async function postJson(url: string, body: unknown) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof data?.error === "string" ? data.error : "server_error");
  return data;
}

/** The list's poster: pick → re-encode to JPEG in the browser → init → PUT → server check. */
export function PosterPick({ documentId, posterUrl }: { documentId: string; posterUrl: string | null }) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const src = preview ?? posterUrl;

  async function pick(file: File | undefined) {
    if (!file) return;
    setError(null);
    setBusy(true);
    try {
      const r = await reencodeImage(file, POSTER_MAX_SIDE);
      if (!r.ok) return setError(PICK_ERRORS[r.error]);
      setPreview(URL.createObjectURL(r.blob));
      const init = await postJson("/api/uploads/init", {
        kind: "poster",
        documentId,
        contentType: "image/jpeg",
        size: r.blob.size,
      });
      const put = await fetch(init.uploadUrl, { method: "PUT", body: r.blob, headers: init.headers });
      if (!put.ok) throw new Error("upload_failed");
      await postJson("/api/uploads/complete", { uploadId: init.uploadId });
      router.refresh();
    } catch (e) {
      setPreview(null);
      setError(UPLOAD_ERRORS[e instanceof Error ? e.message : ""] ?? "আপলোড ব্যর্থ হয়েছে। আবার চেষ্টা করুন।");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setError(null);
    setBusy(true);
    const r = await removePosterAction(documentId);
    setBusy(false);
    if (!r.ok) return setError("সরানো যায়নি। আবার চেষ্টা করুন।");
    setPreview(null);
    router.refresh();
  }

  return (
    <div className="flex items-start gap-4">
      <button
        type="button"
        className="ph overflow-hidden"
        style={{ width: 150, height: 200 }}
        onClick={() => inputRef.current?.click()}
        disabled={busy}
        aria-label={src ? "পোস্টার বদলান" : "পোস্টার আপলোড"}
      >
        {src ? (
          // Presigned GET (5 min) or a local blob: URL; next/image would proxy through the server.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt="পোস্টার" className="size-full object-contain" />
        ) : (
          <span>
            পোস্টার
            <br />
            আপলোড
          </span>
        )}
      </button>
      <div className="flex flex-col gap-2">
        <p className="sub text-[13px]">QR কোডে এই ছবি খুলবে। ছবি না থাকলে লেখা থাকবে “এখন কোনো প্রিভিউ নেই”।</p>
        <div className="flex gap-2">
          <button type="button" className="btn o" onClick={() => inputRef.current?.click()} disabled={busy}>
            {busy ? "অপেক্ষা করুন…" : src ? "ছবি বদলান" : "ছবি দিন"}
          </button>
          {posterUrl && (
            <button type="button" className="btn o" onClick={remove} disabled={busy}>
              ছবি সরান
            </button>
          )}
        </div>
        {error && (
          <p role="alert" className="text-[13px] text-red-700">
            {error}
          </p>
        )}
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => {
          pick(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
    </div>
  );
}
