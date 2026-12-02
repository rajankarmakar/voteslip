"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { GalleryItem } from "@/lib/data/files";
import type { ListDetailsView } from "@/lib/data/lists";
import { fmtDigits } from "@/lib/text";
import { SLIP_LIMITS } from "@/lib/validation/slip";
import { listDetailsAction, saveListAction, setPosterAction } from "../actions";
import { FilePicker } from "./FilePicker";
import { SlipPreview } from "./SlipPreview";
import { preparePoster, uploadError, uploadPoster } from "./upload";

const WARDS = Array.from({ length: 99 }, (_, i) => i + 1);

type Form = {
  centerName: string;
  areaName: string;
  wardNo: string;
  gender: "male" | "female";
  slipLine1: string;
  slipLine2: string;
  slipFooter: string;
  perPage: 4 | 6;
};

/** A saved list's own details and poster. Saving makes its slip PDF stale (made again on ask). */
export function ListEditor({ documentId, digits, onClose }: { documentId: string; digits: "bn" | "en"; onClose: () => void }) {
  const router = useRouter();
  const posterRef = useRef<HTMLInputElement>(null);
  const [loaded, setLoaded] = useState<ListDetailsView | null | undefined>(undefined);
  const [form, setForm] = useState<Form | null>(null);
  const [posterUrl, setPosterUrl] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    let live = true;
    listDetailsAction(documentId)
      .then((d) => {
        if (!live) return;
        setLoaded(d);
        if (!d) return;
        setPosterUrl(d.posterUrl);
        setForm({
          centerName: d.centerName ?? "",
          areaName: d.areaName ?? "",
          wardNo: d.wardNo ? String(d.wardNo) : "",
          gender: d.gender,
          slipLine1: d.slipLine1,
          slipLine2: d.slipLine2,
          slipFooter: d.slipFooter,
          perPage: d.perPage,
        });
      })
      .catch(() => live && setLoaded(null));
    return () => {
      live = false;
    };
  }, [documentId]);

  if (loaded === undefined) return <p className="sub">লোড হচ্ছে…</p>;
  if (!loaded || !form) return <p className="text-red-700">তালিকাটি পাওয়া যায়নি।</p>;

  const set = (patch: Partial<Form>) => setForm({ ...form, ...patch });

  async function save() {
    setBusy(true);
    setMessage(null);
    const r = await saveListAction({ documentId, details: form }).catch(() => null);
    setBusy(false);
    if (!r?.ok) return setMessage({ ok: false, text: r?.error === "rate_limited" ? "অনেকবার চেষ্টা হয়েছে। কিছুক্ষণ পরে চেষ্টা করুন।" : "সংরক্ষণ করা যায়নি।" });
    setMessage({ ok: true, text: "সংরক্ষিত হয়েছে" });
    router.refresh();
  }

  async function pickPoster(f: File | undefined) {
    if (!f) return;
    setMessage(null);
    const p = await preparePoster(f);
    if (!p.ok) return setMessage({ ok: false, text: p.message });
    setBusy(true);
    try {
      await uploadPoster(documentId, p.blob, f.name);
      setPosterUrl(URL.createObjectURL(p.blob));
      router.refresh();
    } catch (e) {
      setMessage({ ok: false, text: uploadError(e) });
    } finally {
      setBusy(false);
    }
  }

  /** A picture from the gallery: nothing uploaded, the stored image is shared. */
  async function pickGalleryPoster(item: GalleryItem) {
    setPicking(false);
    setMessage(null);
    setBusy(true);
    const r = await setPosterAction({ documentId, fileId: item.id }).catch(() => null);
    setBusy(false);
    if (!r?.ok) return setMessage({ ok: false, text: "ছবি দেওয়া যায়নি। আবার চেষ্টা করুন।" });
    setPosterUrl(item.url);
    router.refresh();
  }

  async function removePoster() {
    setBusy(true);
    const r = await setPosterAction({ documentId, fileId: null }).catch(() => null);
    setBusy(false);
    if (!r?.ok) return setMessage({ ok: false, text: "সরানো যায়নি। আবার চেষ্টা করুন।" });
    setPosterUrl(null);
    router.refresh();
  }

  const field = (label: string, key: "centerName" | "areaName" | "slipLine1" | "slipLine2" | "slipFooter", max: number, wide = false) => (
    <label className={`lbl ${wide ? "sm:col-span-2" : ""}`}>
      {label}
      <input className="in" type="text" maxLength={max} value={form[key]} onChange={(e) => set({ [key]: e.target.value })} />
    </label>
  );

  return (
    <div className="flex flex-wrap gap-6">
      <div className="grid min-w-0 flex-[1_1_380px] gap-3 sm:grid-cols-2">
        {field("শিরোনাম (প্রথম লাইন)", "slipLine1", SLIP_LIMITS.line1, true)}
        {field("দ্বিতীয় লাইন", "slipLine2", SLIP_LIMITS.line2, true)}
        {field("কেন্দ্রের নাম", "centerName", SLIP_LIMITS.centerName, true)}
        {field("ভোটার এলাকা", "areaName", SLIP_LIMITS.areaName)}
        <label className="lbl">
          ওয়ার্ড
          <select className="in" value={form.wardNo} onChange={(e) => set({ wardNo: e.target.value })}>
            <option value="">—</option>
            {WARDS.map((w) => (
              <option key={w} value={w}>
                {fmtDigits(String(w).padStart(2, "0"), digits)}
              </option>
            ))}
          </select>
        </label>
        {field("নিচের লাইন (তৈরি করেছে)", "slipFooter", SLIP_LIMITS.footer, true)}
        <label className="lbl">
          তালিকা
          <select className="in" value={form.gender} onChange={(e) => set({ gender: e.target.value as "male" | "female" })}>
            <option value="male">পুরুষ</option>
            <option value="female">মহিলা</option>
          </select>
        </label>
        <fieldset className="flex flex-col gap-2">
          <legend className="lbl pb-1">প্রতি পাতায়</legend>
          <div className="flex gap-4">
            {([6, 4] as const).map((k) => (
              <label key={k} className="flex min-h-11 items-center gap-2">
                <input type="radio" name={`per-${documentId}`} checked={form.perPage === k} onChange={() => set({ perPage: k })} />
                {k === 6 ? "৬টি" : "৪টি"}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="flex flex-col gap-2">
          <span className="lbl">পোস্টার</span>
          <div className="flex flex-wrap items-center gap-2">
            {posterUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={posterUrl} alt="" className="h-11 w-8 rounded object-cover" />
            )}
            <button type="button" className="btn o" onClick={() => posterRef.current?.click()} disabled={busy}>
              {posterUrl ? "নতুন ছবি" : "ছবি দিন"}
            </button>
            <button type="button" className="btn o" onClick={() => setPicking(true)} disabled={busy}>
              আগের ছবি
            </button>
            {posterUrl && (
              <button type="button" className="btn o" onClick={removePoster} disabled={busy}>
                ছবি সরান
              </button>
            )}
          </div>
          <input
            ref={posterRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="sr-only"
            tabIndex={-1}
            onChange={(e) => {
              pickPoster(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </div>
        <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
          <button type="button" className="btn" onClick={save} disabled={busy}>
            {busy ? "অপেক্ষা করুন…" : "সংরক্ষণ করুন"}
          </button>
          <button type="button" className="btn o" onClick={onClose}>
            বন্ধ করুন
          </button>
          {message && (
            <p role={message.ok ? "status" : "alert"} className={message.ok ? "text-primary" : "text-red-700"}>
              {message.text}
            </p>
          )}
        </div>
      </div>
      <div className="flex min-w-0 flex-[1_1_300px] flex-col gap-2">
        <div className="sub text-[14px] font-semibold">নমুনা</div>
        <SlipPreview
          text={{
            line1: form.slipLine1,
            line2: form.slipLine2,
            footer: form.slipFooter,
            centerName: form.centerName,
            areaName: form.areaName,
            wardNo: form.wardNo ? Number(form.wardNo) : null,
          }}
          perPage={form.perPage}
          digits={digits}
          width={360}
        />
        <p className="sub text-[13px]">
          QR কোডের ঠিকানা:{" "}
          <a href={`/p/${loaded.qrCode}`} target="_blank" rel="noopener">
            /p/{loaded.qrCode}
          </a>
        </p>
      </div>
      {picking && <FilePicker kind="image" digits={digits} onPick={pickGalleryPoster} onClose={() => setPicking(false)} />}
    </div>
  );
}
