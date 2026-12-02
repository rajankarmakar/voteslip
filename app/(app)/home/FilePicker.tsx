"use client";

import { useEffect, useRef, useState } from "react";
import type { GalleryItem } from "@/lib/data/files";
import { fmtDigits, fmtNumber } from "@/lib/text";
import { deleteFileAction, galleryAction } from "../actions";

// "আগের ফাইল": pick a voter-list PDF or poster image uploaded before (the gallery, migration
// 0016), instead of uploading it again. Each file is stored once, however many lists use it.
// Mount it to open it (a modal <dialog>); it loads the gallery once, when opened.

const TITLES = { pdf: "আগের ভোটার তালিকা", image: "আগের ছবি" } as const;

function date(d: Date | string, digits: "bn" | "en") {
  const x = new Date(d);
  const s = `${String(x.getDate()).padStart(2, "0")}/${String(x.getMonth() + 1).padStart(2, "0")}/${x.getFullYear()}`;
  return fmtDigits(s, digits);
}

function size(bytes: number | null, digits: "bn" | "en") {
  if (bytes == null) return null;
  return bytes >= 1048576 ? `${fmtDigits((bytes / 1048576).toFixed(1), digits)} MB` : `${fmtNumber(Math.max(1, Math.round(bytes / 1024)), digits)} KB`;
}

export function FilePicker({
  kind,
  digits,
  onPick,
  onClose,
}: {
  kind: "pdf" | "image";
  digits: "bn" | "en";
  onPick: (item: GalleryItem) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [items, setItems] = useState<GalleryItem[] | null | undefined>(undefined);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const n = (v: number) => fmtNumber(v, digits);

  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);

  useEffect(() => {
    let live = true;
    galleryAction(kind)
      .then((r) => live && setItems(r))
      .catch(() => live && setItems(null));
    return () => {
      live = false;
    };
  }, [kind]);

  async function remove(item: GalleryItem) {
    setMessage(null);
    if (kind === "pdf" && item.lists > 0) {
      return setMessage(`এই তালিকাটি ${n(item.lists)}টি স্লিপ-তালিকায় ব্যবহৃত। আগে সেগুলো মুছুন।`);
    }
    const ask = item.lists > 0 ? `ছবিটি ${n(item.lists)}টি তালিকার QR পাতা থেকেও সরে যাবে। মুছবেন?` : "ফাইলটি মুছবেন?";
    if (!window.confirm(ask)) return;
    setBusy(item.id);
    const r = await deleteFileAction(item.id).catch(() => null);
    setBusy(null);
    if (r?.ok) return setItems((xs) => xs?.filter((x) => x.id !== item.id));
    if (r?.reason === "in_use") return setMessage(`এই তালিকাটি ${n(r.lists ?? 1)}টি স্লিপ-তালিকায় ব্যবহৃত। আগে সেগুলো মুছুন।`);
    if (r?.reason === "rate_limited") return setMessage("অনেকবার চেষ্টা হয়েছে। কিছুক্ষণ পরে চেষ্টা করুন।");
    setMessage("মোছা যায়নি। আবার চেষ্টা করুন।");
  }

  const used = (item: GalleryItem) => (item.lists > 0 ? `${n(item.lists)}টি তালিকায়` : "কোনো তালিকায় নেই");

  return (
    <dialog
      ref={ref}
      aria-labelledby={`picker-${kind}`}
      className="m-auto w-[min(640px,calc(100vw-24px))] rounded-xl p-0 backdrop:bg-black/40"
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()} // a click on the backdrop
    >
      <div className="flex max-h-[80dvh] flex-col gap-3 p-5">
        <div className="flex items-center gap-3">
          <h2 id={`picker-${kind}`} className="flex-1 text-xl font-bold">
            {TITLES[kind]}
          </h2>
          <button type="button" className="btn o" onClick={onClose}>
            বন্ধ করুন
          </button>
        </div>
        <p className="sub text-[13px]">একবার আপলোড করা ফাইল আবার ব্যবহার করুন — নতুন করে আপলোড বা জায়গা লাগবে না।</p>
        {message && (
          <p role="alert" className="text-[14px] text-red-700">
            {message}
          </p>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto">
          {items === undefined && <p className="sub">লোড হচ্ছে…</p>}
          {items === null && <p className="text-red-700">তালিকা আনা যায়নি। আবার চেষ্টা করুন।</p>}
          {items?.length === 0 && <p className="sub">এখনো কিছু আপলোড করা হয়নি।</p>}

          {kind === "pdf" && items && items.length > 0 && (
            <ul className="flex flex-col gap-2">
              {items.map((item) => (
                <li key={item.id} className="flex flex-wrap items-center gap-3 rounded-[10px] border border-[#d8d8d2] p-3">
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-semibold">{item.fileName ?? "ভোটার তালিকা"}</span>
                    <span className="sub text-[13px]">
                      {[date(item.createdAt, digits), size(item.sizeBytes, digits), used(item)].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  {item.scanned && <span className="tag">পড়া হয়ে আছে</span>}
                  <button type="button" className="btn" onClick={() => onPick(item)} disabled={busy !== null}>
                    বাছুন
                  </button>
                  <button type="button" className="btn o" onClick={() => remove(item)} disabled={busy !== null}>
                    {busy === item.id ? "মুছছে…" : "মুছুন"}
                  </button>
                </li>
              ))}
            </ul>
          )}

          {kind === "image" && items && items.length > 0 && (
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(132px,1fr))] gap-3">
              {items.map((item) => (
                <li key={item.id} className="flex flex-col gap-1.5 rounded-[10px] border border-[#d8d8d2] p-2">
                  <button
                    type="button"
                    className="flex aspect-[3/4] items-center justify-center overflow-hidden rounded bg-[#f1f1ec]"
                    onClick={() => onPick(item)}
                    disabled={busy !== null}
                    aria-label={`${item.fileName ?? "ছবি"} বাছুন`}
                  >
                    {/* Presigned GET (5 min) from storage; next/image would proxy through the server. */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {item.url && <img src={item.url} alt="" className="h-full w-full object-contain" />}
                  </button>
                  <span className="sub truncate text-[12px]">{used(item)}</span>
                  <button type="button" className="sub self-start text-[13px] underline" onClick={() => remove(item)} disabled={busy !== null}>
                    {busy === item.id ? "মুছছে…" : "মুছুন"}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </dialog>
  );
}
