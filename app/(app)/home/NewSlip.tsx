"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { MAX_PDF_BYTES, sniff } from "@/lib/files";
import { slipFailMessage } from "@/lib/billing/messages";
import { useT } from "@/lib/i18n/client";
import { fmtNumber } from "@/lib/text";
import { DEFAULT_LIST_PLACE, SLIP_LIMITS, type SlipText } from "@/lib/validation/slip";
import type { GalleryItem } from "@/lib/data/files";
import { requestSlipsAction, saveDefaultsAction, saveListAction, saveTextStyleAction, setPosterAction } from "../actions";
import { current } from "./current";
import { FilePicker } from "./FilePicker";
import { scanError, scanList, type ScanProgress } from "./scan";
import { BannerPreview, useFirstSheet } from "./BannerPreview";
import { SlipPreview } from "./SlipPreview";
import { BestPicture, OrientationChoice, SheetLayoutLine, SheetThumb } from "./SheetChoice";
import type { Orientation } from "@/lib/slips/sheet";
import { WardInput, wardValue } from "./WardInput";
import { TextStyleControls } from "./TextStyleControls";
import { slipFont } from "./slip-font";
import { resetStyles, resolveStyles, sizeLimits, styleLayout, withStyles, type FieldStyle, type StyleBook, type StyleField } from "@/lib/slips/text-style";
import { listFromFile, preparePoster, problemText, uploadError, uploadListPdf, uploadPoster, type NewListResult } from "./upload";

type Scan =
  | { k: "idle" }
  | { k: "uploading"; pct: number }
  | ScanProgress
  | { k: "ok"; found: number; expected: number | null }
  | { k: "failed"; problem: string | null }
  | { k: "error"; message: string };

const input = "in";
/** Slip units → screen px for the text inputs: banner sizes are in 0.1 mm, about twice classic's px. */
const INPUT_SCALE = { classic: 1, banner: 0.5 } as const;

/** A picked option card, or an unpicked one. */
const choice = (on: boolean) =>
  on ? { border: "2px solid var(--color-primary)", background: "var(--color-primary-tint)", fontWeight: 600 } : { border: "1px solid #c9c9c2" };

/** The poster: a new picture (uploaded on "make"), or one already in the gallery. */
type Poster = { k: "new"; blob: Blob; url: string; name: string } | { k: "gallery"; fileId: string; url: string | null; name: string };

/**
 * "নতুন স্লিপ": one voter list PDF at a time, uploaded now or picked from the gallery (uploaded
 * before). A new upload's boxes are read right away; a PDF already checked once is ready at
 * once. Meanwhile the user types the list's centre, area and ward, the slip text and poster.
 * "পিডিএফ তৈরি করুন" saves it all and asks the workers for the slip PDF.
 */
export function NewSlip({
  defaults,
  digits,
  ocrLang,
  preset,
  blocked = null,
}: {
  defaults: SlipText;
  digits: "bn" | "en";
  ocrLang: "ben" | "ben+eng";
  /** Files chosen on the media page ("স্লিপে ব্যবহার"): start the form with them. */
  preset?: { pdf: GalleryItem | null; poster: GalleryItem | null };
  /** No new PDF can be made now (free limit, expired, suspended): the list can still be saved. */
  blocked?: { title: string; text: string; upgrade: string | null } | null;
}) {
  const router = useRouter();
  const t = useT();
  const formRef = useRef<HTMLElement>(null);
  const presetDone = useRef(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const posterRef = useRef<HTMLInputElement>(null);
  const stopRef = useRef(false);
  const n = (v: number) => fmtNumber(v, digits);

  const [fileName, setFileName] = useState<string | null>(null);
  const [picker, setPicker] = useState<"pdf" | "image" | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [documentId, setDocumentId] = useState<string | null>(null);
  const [scan, setScan] = useState<Scan>({ k: "idle" });

  const [gender, setGender] = useState<"male" | "female">("male");
  const [centerName, setCenterName] = useState<string>(DEFAULT_LIST_PLACE.centerName);
  const [areaName, setAreaName] = useState<string>(DEFAULT_LIST_PLACE.areaName);
  const [wardNo, setWardNo] = useState(String(DEFAULT_LIST_PLACE.wardNo));

  // Only the voter list and slips-per-page are needed; per page starts at 6 every time.
  const [text, setText] = useState<SlipText>({ ...defaults, perPage: 6 });
  const [design, setDesign] = useState<"classic" | "banner">("classic");
  const [orientation, setOrientation] = useState<Orientation>("landscape");
  const perPage = text.perPage;
  // sizes and weights: per design, slips per page and orientation; saved for the user as they change
  const layout = styleLayout(design, perPage, orientation);
  const styles = resolveStyles(text.textStyle, layout);
  const customised = Boolean(text.textStyle?.[layout]);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<StyleBook | null>(null);
  const flushStyles = () => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = null;
    const book = pending.current;
    pending.current = null;
    if (book) void saveTextStyleAction(book).catch(() => {}); // the next change or "make" saves it again
  };
  const setBook = (book: StyleBook) => {
    setText((cur) => ({ ...cur, textStyle: book }));
    pending.current = book;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(flushStyles, 600);
  };
  const setStyle = (k: StyleField, s: FieldStyle) => setBook(withStyles(text.textStyle, layout, { ...styles, [k]: s }));
  const resetStyle = () => setBook(resetStyles(text.textStyle, layout));
  // leaving the page saves a change still waiting for its pause
  useEffect(() => {
    const flush = () => flushStyles();
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refs only
  }, []);
  const [poster, setPoster] = useState<Poster | null>(() =>
    preset?.poster ? { k: "gallery", fileId: preset.poster.id, url: preset.poster.url, name: preset.poster.fileName ?? "" } : null,
  );
  const [posterError, setPosterError] = useState<string | null>(null);

  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  // "make" pressed before the list was read: made as soon as reading passes.
  const [queued, setQueued] = useState(false);
  const queuedRef = useRef(false);
  const makeRef = useRef<(id: string, voters: number | null) => Promise<void>>(async () => {});

  const working = scan.k === "uploading" || scan.k === "loading" || scan.k === "page";

  // Leaving the page stops the reading; warn first.
  useEffect(() => {
    if (!working) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [working]);
  useEffect(() => () => void (stopRef.current = true), []);

  async function choose(f: File | undefined) {
    setFileError(null);
    setMessage(null);
    if (!f || working) return;
    if (f.size > MAX_PDF_BYTES) return setFileError(t.newSlip.tooBig);
    if (sniff(new Uint8Array(await f.slice(0, 8).arrayBuffer())) !== "pdf") return setFileError(t.newSlip.notPdf);
    await start(f.name, () => uploadListPdf(f, gender, (pct) => setScan({ k: "uploading", pct })));
  }

  /** A PDF from the gallery: no upload; no scan either when it was checked before. */
  async function pickPdf(item: GalleryItem) {
    setPicker(null);
    setFileError(null);
    setMessage(null);
    if (working) return;
    await start(item.fileName ?? t.picker.fallbackPdf, () => listFromFile(item.id, gender, item.fileName));
  }

  async function start(name: string, makeList: () => Promise<NewListResult>) {
    setFileName(name);
    setDocumentId(null);
    stopRef.current = false;
    let id: string;
    try {
      setScan({ k: "uploading", pct: 0 });
      const made = await makeList();
      id = made.documentId;
      setDocumentId(id);
      if (made.scanned) {
        setScan({ k: "ok", found: made.scanned.found, expected: made.scanned.expected });
        if (queuedRef.current) return makeRef.current(id, made.scanned.found);
        return router.refresh();
      }
    } catch (e) {
      unqueue();
      return setScan({ k: "error", message: uploadError(e, t) });
    }
    try {
      const r = await scanList(id, ocrLang, setScan, () => stopRef.current);
      if (!r) return;
      setScan(r.passed ? { k: "ok", found: r.found, expected: r.expected } : { k: "failed", problem: r.problem });
      if (r.passed && queuedRef.current) return makeRef.current(id, r.found);
    } catch (e) {
      setScan({ k: "error", message: scanError(e, t) });
    }
    unqueue();
    router.refresh(); // the saved lists below show it too
  }

  async function pickPoster(f: File | undefined) {
    setPosterError(null);
    if (!f) return;
    const r = await preparePoster(f);
    if (!r.ok) return setPosterError(problemText(r.problem, t));
    dropPoster();
    setPoster({ k: "new", blob: r.blob, url: URL.createObjectURL(r.blob), name: f.name });
  }

  function pickGalleryPoster(item: GalleryItem) {
    setPicker(null);
    setPosterError(null);
    dropPoster();
    setPoster({ k: "gallery", fileId: item.id, url: item.url, name: item.fileName ?? "" });
  }

  function dropPoster() {
    if (poster?.k === "new") URL.revokeObjectURL(poster.url);
    setPoster(null);
  }

  function unqueue() {
    queuedRef.current = false;
    setQueued(false);
  }

  function reset() {
    unqueue();
    setFileName(null);
    setDocumentId(null);
    setScan({ k: "idle" });
    setCenterName(DEFAULT_LIST_PLACE.centerName);
    setAreaName(DEFAULT_LIST_PLACE.areaName);
    setWardNo(String(DEFAULT_LIST_PLACE.wardNo));
    dropPoster();
  }

  /** The button: make now if the list is read; otherwise make it the moment reading passes. */
  function onMake() {
    if (scan.k === "ok" && documentId) return make(documentId, scan.found);
    if (working) {
      queuedRef.current = true;
      setQueued(true);
      setMessage(null);
    }
  }

  async function make(documentId: string, voters: number | null) {
    unqueue();
    setBusy(true);
    setMessage(null);
    try {
      const fail = (r: { ok: boolean; error?: string }) => {
        if (!r.ok) throw new Error(r.error ?? "server_error");
      };
      fail(await saveDefaultsAction(text));
      if (poster?.k === "new") await uploadPoster(documentId, poster.blob, poster.name);
      if (poster?.k === "gallery") fail(await setPosterAction({ documentId, fileId: poster.fileId }));
      fail(
        await saveListAction({
          documentId,
          details: { ...text, centerName, areaName, wardNo: wardValue(wardNo), gender, design, orientation },
        }),
      );
      if (blocked) {
        // save-only: the list, its text and poster are kept; no PDF is asked for
        reset();
        setMessage({ ok: true, text: t.plan.listSaved });
        return router.refresh();
      }
      const made = await requestSlipsAction(documentId);
      if (!made.ok) {
        // the list is saved; only making its PDF was refused (plan limit, suspended, too many tries)
        router.refresh();
        return setMessage({ ok: false, text: slipFailMessage(made, t, digits) });
      }
      current.add({
        documentId,
        title: t.common.listTitle(areaName.trim() || fileName || t.common.list, gender),
        place: areaName.trim() || fileName || "",
        gender,
        centerName: centerName.trim(),
        wardNo: wardValue(wardNo),
        voters,
        perPage,
        at: Date.now(),
      });
      reset();
      setMessage({ ok: true, text: t.newSlip.started });
      router.refresh();
    } catch (e) {
      const code = e instanceof Error ? e.message : "";
      const known = code === "rate_limited" ? t.common.rateLimited : code === "invalid_request" ? t.common.invalid : null;
      setMessage({ ok: false, text: known ?? uploadError(e, t) });
    } finally {
      setBusy(false);
    }
  }

  // the auto-make after reading uses the form as it is then, not as it was when reading began
  useEffect(() => {
    makeRef.current = make;
  });

  const previewText = {
    line1: text.slipLine1,
    line2: text.slipLine2,
    footer: text.slipFooter,
    centerName,
    areaName,
    wardNo: wardValue(wardNo),
  };
  // the banner design's preview is the real first sheet, once the list is read
  const sheet = useFirstSheet(design === "banner" ? documentId : null, scan.k === "ok", text.perPage);

  const status = (() => {
    switch (scan.k) {
      case "uploading":
        return { line: scan.pct > 0 ? t.newSlip.uploading(scan.pct) : t.newSlip.preparing, pct: scan.pct };
      case "loading":
        return { line: scan.pct != null ? `${t.scan[scan.what]} ${n(scan.pct)}%` : t.scan[scan.what], pct: scan.pct ?? 0 };
      case "page":
        return { line: t.newSlip.readingPage(scan.pageNo, scan.numPages), pct: (scan.pageNo / scan.numPages) * 100 };
      case "ok":
        return { line: t.newSlip.matched(scan.found, scan.expected), pct: 100 };
      default:
        return null;
    }
  })();

  // Arrived from the media page with a file: use it once, then drop it from the URL so a
  // reload doesn't make another list.
  useEffect(() => {
    if (presetDone.current || !(preset?.pdf || preset?.poster)) return;
    presetDone.current = true;
    const pdf = preset.pdf;
    if (pdf) void Promise.resolve().then(() => pickPdf(pdf)); // starts server work: makes the list
    router.replace("/", { scroll: false });
    formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once, for the files in the URL
  }, []);

  /** One slip line: its label with size and weight controls, then its input in the slip's face. */
  const field = (k: StyleField, label: string, control: (id: string, style: CSSProperties) => ReactNode) => {
    const id = `slip-${k}`;
    const { min, max } = sizeLimits(layout)[k];
    return (
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <label htmlFor={id} className="lbl">
            {label}
          </label>
          <TextStyleControls label={label} value={styles[k]} min={min} max={max} digits={digits} onChange={(s) => setStyle(k, s)} />
        </div>
        {control(id, { ...slipFont(styles[k], INPUT_SCALE[design]), marginTop: 0, lineHeight: 1.5, minHeight: 52, color: "var(--color-ink)" })}
      </div>
    );
  };

  return (
    <section ref={formRef} aria-labelledby="new-h" className="card flex flex-wrap gap-7 p-6">
      <div className="flex min-w-0 flex-[1_1_420px] flex-col gap-5">
        <h2 id="new-h" className="!mb-0 text-2xl font-bold">
          {t.newSlip.title}
        </h2>

        {/* 1. the list */}
        <div className="flex flex-col gap-2">
          <div className="font-semibold">{t.newSlip.step1}</div>
          {!fileName ? (
            // One dashed box: drop or pick a new PDF on the left, or reuse one on the right.
            <div
              className="flex min-h-11 flex-wrap items-stretch rounded-xl border-2 border-dashed"
              style={{
                borderColor: dragOver ? "var(--color-primary)" : "#8a8a84",
                background: dragOver ? "var(--color-primary-tint)" : "#fafaf8",
              }}
              onDragOver={(e) => (e.preventDefault(), setDragOver(true))}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                choose(e.dataTransfer.files[0]);
              }}
            >
              <label className="flex min-w-0 flex-[1_1_220px] cursor-pointer items-center gap-3.5 p-4">
                <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#0f6b4f" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12 16V4" />
                  <path d="M7 9l5-5 5 5" />
                  <path d="M4 20h16" />
                </svg>
                <span className="flex flex-col">
                  <span className="font-semibold">{t.newSlip.dropPdf}</span>
                  <span className="sub text-[13px]">{t.newSlip.onePerTime}</span>
                </span>
                <input
                  ref={fileRef}
                  type="file"
                  accept="application/pdf,.pdf"
                  className="sr-only"
                  onChange={(e) => {
                    choose(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
              </label>
              <span aria-hidden="true" className="my-3 w-px self-stretch bg-[#c9c9c2]" />
              <button
                type="button"
                className="flex flex-[0_1_auto] items-center gap-2.5 rounded-r-xl p-4 text-left font-semibold text-[var(--color-primary)] hover:bg-[var(--color-primary-tint)]"
                onClick={() => setPicker("pdf")}
              >
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                </svg>
                <span className="flex flex-col">
                  <span>{t.newSlip.pickOld}</span>
                  <span className="sub text-[13px] font-normal">{t.newSlip.noReupload}</span>
                </span>
              </button>
            </div>
          ) : (
            <div className="flex flex-col gap-3 rounded-xl p-3.5" style={{ background: "var(--color-ground)" }}>
              <div className="flex items-center gap-3">
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate font-semibold">{fileName}</span>
                  {status && (
                    <span className="sub text-[13px]" aria-live="polite">
                      {status.line}
                    </span>
                  )}
                </span>
                {status && scan.k !== "ok" && (
                  <span className="bar w-[120px]" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(status.pct)}>
                    <i style={{ width: `${Math.max(4, status.pct)}%` }} />
                  </span>
                )}
                {scan.k === "ok" && <span className="tag">{t.common.ready}</span>}
              </div>
              {scan.k === "failed" && (
                <div role="alert" className="flex flex-col gap-1">
                  {(scan.problem ?? "").split("\n").filter(Boolean).map((l) => (
                    <p key={l} className="tag w">
                      {l}
                    </p>
                  ))}
                  <p className="sub text-[13px]">{t.newSlip.stopped}</p>
                </div>
              )}
              {scan.k === "error" && (
                <p role="alert" className="text-[14px] text-red-700">
                  {scan.message}
                </p>
              )}

              <label className="lbl max-w-[200px]">
                {t.common.list}
                <select className={input} value={gender} onChange={(e) => setGender(e.target.value as "male" | "female")}>
                  <option value="male">{t.common.male}</option>
                  <option value="female">{t.common.female}</option>
                </select>
              </label>
              {(scan.k === "failed" || scan.k === "error") && (
                <div>
                  <button type="button" className="btn o" onClick={reset}>
                    {t.newSlip.otherList}
                  </button>
                </div>
              )}
            </div>
          )}
          {fileError && (
            <p role="alert" className="text-[14px] text-red-700">
              {fileError}
            </p>
          )}
        </div>

        {/* 2. slip text: the lines, sizes and weights are shared defaults; centre, area and ward
            belong to this list. Each line's size and weight sit on its label row. */}
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-0.5">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <div className="font-semibold">{t.newSlip.step2}</div>
              <button type="button" className="btn o !min-h-9 gap-1.5 !px-3 !py-1.5 text-[14px] disabled:!cursor-not-allowed disabled:!opacity-40" onClick={resetStyle} disabled={!customised}>
                <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3 12a9 9 0 1 0 3-6.7" />
                  <path d="M3 4v5h5" />
                </svg>
                {t.newSlip.resetStyles}
              </button>
            </div>
            <p className="sub text-[13px]">{t.newSlip.styleNote}</p>
          </div>
          {field("line1", t.newSlip.line1, (id, style) => (
            <input id={id} className={input} style={style} type="text" maxLength={SLIP_LIMITS.line1} value={text.slipLine1} onChange={(e) => setText({ ...text, slipLine1: e.target.value })} />
          ))}
          {field("line2", t.newSlip.line2, (id, style) => (
            <input id={id} className={input} style={style} type="text" maxLength={SLIP_LIMITS.line2} value={text.slipLine2} onChange={(e) => setText({ ...text, slipLine2: e.target.value })} />
          ))}
          {/* this list's own details: typed, never read from the list, not kept as defaults */}
          {field("center", t.newSlip.centerName, (id, style) => (
            <input id={id} className={input} style={style} type="text" maxLength={SLIP_LIMITS.centerName} value={centerName} onChange={(e) => setCenterName(e.target.value)} />
          ))}
          {field("area", t.newSlip.areaName, (id, style) => (
            <input id={id} className={input} style={style} type="text" maxLength={SLIP_LIMITS.areaName} value={areaName} onChange={(e) => setAreaName(e.target.value)} />
          ))}
          {field("ward", t.common.ward, (id, style) => (
            <WardInput id={id} className={input} style={style} value={wardNo} onChange={setWardNo} digits={digits} />
          ))}
          {field("footer", t.newSlip.footer, (id, style) => (
            <input id={id} className={input} style={style} type="text" maxLength={SLIP_LIMITS.footer} value={text.slipFooter} onChange={(e) => setText({ ...text, slipFooter: e.target.value })} />
          ))}
        </div>

        {/* 3. poster, 4. per page */}
        <div className="flex flex-wrap items-start gap-5">
          <div className="flex max-w-[360px] flex-col gap-2">
            <div className="font-semibold">{t.newSlip.step3}</div>
            <button
              type="button"
              className="flex min-h-11 items-center gap-3 rounded-[10px] border border-[#c9c9c2] bg-white p-2.5 text-left"
              onClick={() => posterRef.current?.click()}
            >
              {poster?.url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={poster.url} alt="" className="h-[58px] w-11 rounded object-cover" />
              ) : (
                <span className="h-[58px] w-11 rounded border border-dashed border-[#8a8a84] bg-[#f1f1ec]" />
              )}
              <span className="flex flex-col">
                <span className="font-semibold">{poster ? t.newSlip.newPicture : t.newSlip.addPicture}</span>
                <span className="sub text-[12px]">{design === "banner" ? t.newSlip.printedOnTop : t.newSlip.qrOpens}</span>
              </span>
            </button>
            <div className="flex gap-4">
              <button type="button" className="sub self-start text-[13px] underline" onClick={() => setPicker("image")}>
                {t.newSlip.pickOldPicture}
              </button>
              {poster && (
                <button type="button" className="sub self-start text-[13px] underline" onClick={dropPoster}>
                  {t.newSlip.removePicture}
                </button>
              )}
            </div>
            {posterError && (
              <p role="alert" className="text-[13px] text-red-700">
                {posterError}
              </p>
            )}
            {design === "banner" && <BestPicture perPage={text.perPage} orientation={orientation} />}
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
          <fieldset className="flex flex-col gap-2">
            <legend className="pb-2 font-semibold">{t.newSlip.step4}</legend>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t.common.design}>
              {(["classic", "banner"] as const).map((d) => (
                <label key={d} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-[10px] px-4 py-2" style={choice(design === d)}>
                  <input type="radio" name="design" checked={design === d} onChange={() => setDesign(d)} />
                  {t.common.designName(d)}
                </label>
              ))}
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              {([6, 4] as const).map((k) => (
                <label key={k} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-[10px] px-4 py-2" style={choice(text.perPage === k)}>
                  <input type="radio" name="perPage" checked={text.perPage === k} onChange={() => setText({ ...text, perPage: k })} />
                  {t.common.perPageN(k)}
                </label>
              ))}
            </div>
            <div className="mt-2">
              <OrientationChoice value={orientation} onChange={setOrientation} name="orientation" card={choice} />
            </div>
            <SheetLayoutLine design={design} perPage={text.perPage} orientation={orientation} />
          </fieldset>
        </div>

        <div className="flex flex-col gap-2">
          {blocked && (
            <div role="alert" className="flex flex-col gap-1.5 rounded-[12px] border border-red-200 bg-red-50 p-3.5 text-red-800">
              <strong>{blocked.title}</strong>
              <span className="text-[14px]">{blocked.text}</span>
              {blocked.upgrade && (
                <Link href="/upgrade" className="btn mt-1 self-start bg-red-700 px-4 text-[15px]">
                  {blocked.upgrade}
                </Link>
              )}
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn self-start px-6 text-lg font-bold disabled:cursor-not-allowed"
              style={{ minHeight: 52 }}
              onClick={onMake}
              disabled={!!blocked || busy || queued || !(scan.k === "ok" || working)}
            >
              {busy && !blocked ? t.common.wait : queued && !blocked ? t.newSlip.afterReading : t.newSlip.makePdf}
            </button>
            {blocked && (
              <button
                type="button"
                className="btn o self-start px-5"
                style={{ minHeight: 52 }}
                onClick={onMake}
                disabled={busy || queued || !(scan.k === "ok" || working)}
              >
                {busy ? t.common.wait : queued ? t.newSlip.afterReading : t.plan.saveList}
              </button>
            )}
          </div>
          {!fileName && <p className="sub text-[13px]">{t.newSlip.onlyList}</p>}
          {working && (
            <p className="sub text-[13px]" aria-live="polite">
              {queued ? t.newSlip.queuedNote : t.newSlip.workingNote}
            </p>
          )}
          {queued && (
            <button type="button" className="sub self-start text-[13px] underline" onClick={unqueue}>
              {t.common.cancel}
            </button>
          )}
          {message && (
            <p role={message.ok ? "status" : "alert"} className={message.ok ? "text-primary" : "text-red-700"}>
              {message.text}
            </p>
          )}
        </div>
      </div>

      <div className="flex min-w-0 flex-[1_1_340px] flex-col gap-2.5">
        <div className="sub text-[14px] font-semibold">{design === "banner" ? t.common.firstPage : t.common.sample}</div>
        <div className="max-w-full overflow-hidden">
          {design === "banner" ? (
            <BannerPreview text={previewText} digits={digits} pictureUrl={poster?.url ?? null} boxes={sheet} perPage={text.perPage} orientation={orientation} styles={styles} />
          ) : (
            <div className="flex flex-col gap-2.5">
              <SlipPreview text={previewText} perPage={text.perPage} digits={digits} styles={styles} />
              <div className="flex items-center gap-3">
                <SheetThumb design="classic" perPage={text.perPage} orientation={orientation} width={orientation === "portrait" ? 64 : 90} />
                <SheetLayoutLine design="classic" perPage={text.perPage} orientation={orientation} />
              </div>
            </div>
          )}
        </div>
        <p className="sub max-w-[448px] text-[13px]">{t.newSlip.previewNote}</p>
        {design === "banner" && <p className="sub max-w-[448px] text-[13px]">{t.newSlip.bannerNote}</p>}
      </div>
      {picker && (
        <FilePicker
          kind={picker}
          digits={digits}
          onPick={picker === "pdf" ? pickPdf : pickGalleryPoster}
          onClose={() => setPicker(null)}
        />
      )}
    </section>
  );
}
