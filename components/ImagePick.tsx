"use client";

import { useRef } from "react";
import type { ReencodeError } from "@/lib/reencode";

export const PICK_ERRORS: Record<ReencodeError, string> = {
  unsupported: "শুধু JPG, PNG বা WebP ছবি দিন।",
  too_large: "ছবিটি অনেক বড়।",
  decode_failed: "ছবিটি পড়া যায়নি।",
};

export const UPLOAD_ERRORS: Record<string, string> = {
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

/** init → presigned PUT → complete (server re-checks size + whole-file content). */
export async function uploadImage(
  target: { kind: "photo" | "symbol"; candidateId: string } | { kind: "logo" },
  blob: Blob,
) {
  const init = await postJson("/api/uploads/init", { ...target, contentType: "image/jpeg", size: blob.size });
  const put = await fetch(init.uploadUrl, { method: "PUT", body: blob, headers: init.headers });
  if (!put.ok) throw new Error("upload_failed");
  await postJson("/api/uploads/complete", { uploadId: init.uploadId });
}

/** Click-to-pick image box: shows the new preview, else the stored image, else a placeholder. */
export function ImagePick(props: {
  label: string;
  currentUrl: string | null;
  previewUrl: string | null;
  error: string | null;
  disabled: boolean;
  onPick: (f: File | undefined) => void;
  width?: number;
  height?: number;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const src = props.previewUrl ?? props.currentUrl;
  return (
    <div className="flex flex-col items-center gap-2">
      <button
        type="button"
        className="ph overflow-hidden"
        style={{ width: props.width ?? 140, height: props.height ?? 160 }}
        onClick={() => inputRef.current?.click()}
        disabled={props.disabled}
        aria-label={`${props.label} ${src ? "বদলান" : "আপলোড"}`}
      >
        {src ? (
          // Presigned GET (5 min) or a local blob: URL; next/image would proxy through the server.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt={props.label} className="size-full object-contain" />
        ) : (
          <span>
            {props.label}
            <br />
            আপলোড
          </span>
        )}
      </button>
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => {
          props.onPick(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {props.error && (
        <p role="alert" className="max-w-36 text-center text-[13px] text-red-700">
          {props.error}
        </p>
      )}
    </div>
  );
}
