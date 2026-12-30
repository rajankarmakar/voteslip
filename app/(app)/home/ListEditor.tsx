"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { GalleryItem } from "@/lib/data/files";
import type { ListDetailsView } from "@/lib/data/lists";
import { useT } from "@/lib/i18n/client";
import { SLIP_LIMITS } from "@/lib/validation/slip";
import { listDetailsAction, saveListAction, setPosterAction } from "../actions";
import { FilePicker } from "./FilePicker";
import { BannerPreview, useFirstSheet } from "./BannerPreview";
import { SlipPreview } from "./SlipPreview";
import { BestPicture, OrientationChoice, SheetLayoutLine, SheetThumb } from "./SheetChoice";
import type { Orientation } from "@/lib/slips/sheet";
import { WardInput, wardValue } from "./WardInput";
import { preparePoster, problemText, uploadError, uploadPoster } from "./upload";
import { resolveStyles, styleLayout } from "@/lib/slips/text-style";


type Form = {
  centerName: string;
  areaName: string;
  wardNo: string;
  gender: "male" | "female";
  slipLine1: string;
  slipLine2: string;
  slipFooter: string;
  perPage: 4 | 6;
  design: "classic" | "banner";
  orientation: Orientation;
};

/** A saved list's own details and poster. Saving makes its slip PDF stale (made again on ask). */
export function ListEditor({ documentId, digits, onClose }: { documentId: string; digits: "bn" | "en"; onClose: () => void }) {
  const router = useRouter();
  const t = useT();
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
          design: d.design,
          orientation: d.orientation,
        });
      })
      .catch(() => live && setLoaded(null));
    return () => {
      live = false;
    };
  }, [documentId]);

  // the banner design's preview: the real first sheet (null until cut, or when the list is unchecked)
  const sheet = useFirstSheet(form?.design === "banner" ? documentId : null, true, form?.perPage ?? 6);

  if (loaded === undefined) return <p className="sub">{t.common.loading}</p>;
  if (!loaded || !form) return <p className="text-red-700">{t.editor.notFound}</p>;

  const set = (patch: Partial<Form>) => setForm({ ...form, ...patch });

  async function save() {
    setBusy(true);
    setMessage(null);
    const details = { ...form!, wardNo: wardValue(form!.wardNo) };
    const r = await saveListAction({ documentId, details }).catch(() => null);
    setBusy(false);
    if (!r?.ok) return setMessage({ ok: false, text: r?.error === "rate_limited" ? t.common.rateLimited : t.editor.saveFailed });
    setMessage({ ok: true, text: t.common.saved });
    router.refresh();
  }

  async function pickPoster(f: File | undefined) {
    if (!f) return;
    setMessage(null);
    const p = await preparePoster(f);
    if (!p.ok) return setMessage({ ok: false, text: problemText(p.problem, t) });
    setBusy(true);
    try {
      await uploadPoster(documentId, p.blob, f.name);
      setPosterUrl(URL.createObjectURL(p.blob));
      router.refresh();
    } catch (e) {
      setMessage({ ok: false, text: uploadError(e, t) });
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
    if (!r?.ok) return setMessage({ ok: false, text: t.editor.pictureFailed });
    setPosterUrl(item.url);
    router.refresh();
  }

  async function removePoster() {
    setBusy(true);
    const r = await setPosterAction({ documentId, fileId: null }).catch(() => null);
    setBusy(false);
    if (!r?.ok) return setMessage({ ok: false, text: t.editor.removeFailed });
    setPosterUrl(null);
    router.refresh();
  }

  // the list's own sizes and weights (changed on the home form; kept as they are here)
  const styles = resolveStyles(loaded?.textStyle, styleLayout(form.design, form.perPage, form.orientation));
  const previewText = {
    line1: form.slipLine1,
    line2: form.slipLine2,
    footer: form.slipFooter,
    centerName: form.centerName,
    areaName: form.areaName,
    wardNo: wardValue(form.wardNo),
  };

  const field = (label: string, key: "centerName" | "areaName" | "slipLine1" | "slipLine2" | "slipFooter", max: number, wide = false) => (
    <label className={`lbl ${wide ? "sm:col-span-2" : ""}`}>
      {label}
      <input className="in" type="text" maxLength={max} value={form[key]} onChange={(e) => set({ [key]: e.target.value })} />
    </label>
  );

  return (
    <div className="flex flex-wrap gap-6">
      <div className="grid min-w-0 flex-[1_1_380px] gap-3 sm:grid-cols-2">
        {field(t.newSlip.line1, "slipLine1", SLIP_LIMITS.line1, true)}
        {field(t.newSlip.line2, "slipLine2", SLIP_LIMITS.line2, true)}
        {field(t.newSlip.centerName, "centerName", SLIP_LIMITS.centerName, true)}
        {field(t.newSlip.areaName, "areaName", SLIP_LIMITS.areaName)}
        <label className="lbl">
          {t.common.ward}
          <WardInput className="in" value={form.wardNo} onChange={(v) => set({ wardNo: v })} digits={digits} />
        </label>
        {field(t.newSlip.footer, "slipFooter", SLIP_LIMITS.footer, true)}
        <label className="lbl">
          {t.common.list}
          <select className="in" value={form.gender} onChange={(e) => set({ gender: e.target.value as "male" | "female" })}>
            <option value="male">{t.common.male}</option>
            <option value="female">{t.common.female}</option>
          </select>
        </label>
        <fieldset className="flex flex-col gap-2">
          <legend className="lbl pb-1">{t.common.design}</legend>
          <div className="flex flex-wrap gap-x-4">
            {(["classic", "banner"] as const).map((d) => (
              <label key={d} className="flex min-h-11 items-center gap-2">
                <input type="radio" name={`design-${documentId}`} checked={form.design === d} onChange={() => set({ design: d })} />
                {t.common.designName(d)}
              </label>
            ))}
          </div>
          <div className="flex flex-wrap gap-x-4">
            {([6, 4] as const).map((k) => (
              <label key={k} className="flex min-h-11 items-center gap-2">
                <input type="radio" name={`per-${documentId}`} checked={form.perPage === k} onChange={() => set({ perPage: k })} />
                {t.common.perPageN(k)}
              </label>
            ))}
          </div>
          <OrientationChoice value={form.orientation} onChange={(o) => set({ orientation: o })} name={`orientation-${documentId}`} />
          <SheetLayoutLine design={form.design} perPage={form.perPage} orientation={form.orientation} />
        </fieldset>
        <div className="flex flex-col gap-2">
          <span className="lbl">{t.editor.poster}</span>
          <div className="flex flex-wrap items-center gap-2">
            {posterUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={posterUrl} alt="" className="h-11 w-8 rounded object-cover" />
            )}
            <button type="button" className="btn o" onClick={() => posterRef.current?.click()} disabled={busy}>
              {posterUrl ? t.editor.newPicture : t.newSlip.addPicture}
            </button>
            <button type="button" className="btn o" onClick={() => setPicking(true)} disabled={busy}>
              {t.editor.oldPicture}
            </button>
            {posterUrl && (
              <button type="button" className="btn o" onClick={removePoster} disabled={busy}>
                {t.newSlip.removePicture}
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
          {form.design === "banner" && <BestPicture perPage={form.perPage} orientation={form.orientation} />}
        </div>
        <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
          <button type="button" className="btn" onClick={save} disabled={busy}>
            {busy ? t.common.wait : t.common.save}
          </button>
          <button type="button" className="btn o" onClick={onClose}>
            {t.common.close}
          </button>
          {message && (
            <p role={message.ok ? "status" : "alert"} className={message.ok ? "text-primary" : "text-red-700"}>
              {message.text}
            </p>
          )}
        </div>
      </div>
      <div className="flex min-w-0 flex-[1_1_300px] flex-col gap-2">
        <div className="sub text-[14px] font-semibold">{form.design === "banner" ? t.common.firstPage : t.common.sample}</div>
        {form.design === "banner" ? (
          <BannerPreview text={previewText} digits={digits} pictureUrl={posterUrl} boxes={sheet} perPage={form.perPage} orientation={form.orientation} maxWidth={420} styles={styles} />
        ) : (
          <>
            <SlipPreview text={previewText} perPage={form.perPage} digits={digits} width={360} styles={styles} />
            <SheetThumb design="classic" perPage={form.perPage} orientation={form.orientation} width={form.orientation === "portrait" ? 56 : 80} />
          </>
        )}
        <p className="sub text-[13px]">
          {t.editor.qrAddress}{" "}
          <a href={`/p/${loaded.qrCode}`} target="_blank" rel="noopener">
            /p/{loaded.qrCode}
          </a>
        </p>
      </div>
      {picking && <FilePicker kind="image" digits={digits} onPick={pickGalleryPoster} onClose={() => setPicking(false)} />}
    </div>
  );
}
