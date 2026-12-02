"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Pagination } from "@/components/Pagination";
import type { MediaItem } from "@/lib/data/files";
import { fmtDigits, fmtNumber } from "@/lib/text";
import { deleteFileAction } from "../actions";
import { DropOverlay, UploadStrip, useFileDrop } from "./MediaUpload";
import { useUploads } from "./uploads";
import { useMediaView } from "./view";

/** A gallery file as the page shows it; date and size are formatted on the server. */
export type MediaRow = Omit<MediaItem, "createdAt"> & { date: string; size: string | null };

const COLS = { 2: "min-[761px]:grid-cols-2", 3: "min-[761px]:grid-cols-3", 4: "min-[761px]:grid-cols-4" } as const;

type Tag = { text: string; cls: string };

function Dots() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <circle cx="12" cy="5" r="1.8" />
      <circle cx="12" cy="12" r="1.8" />
      <circle cx="12" cy="19" r="1.8" />
    </svg>
  );
}

function Badge({ f }: { f: MediaRow }) {
  return (
    <span className={`rounded-md px-2 py-0.5 text-[11px] font-bold tracking-[0.04em] ${f.kind === "pdf" ? "bg-[#fde8e4] text-[#9a2a17]" : "bg-white text-[#3b4a42]"}`}>
      {f.kind === "pdf" ? "PDF" : "ছবি"}
    </span>
  );
}

function Pill({ t }: { t: Tag }) {
  return <span className={`inline-block rounded-full px-2 text-[12px] ${t.cls}`}>{t.text}</span>;
}

const MENU_W = 176;
const MENU_H = 96;

/** "স্লিপে ব্যবহার": the Dashboard's new-slip form, started with this file (list PDF or poster). */
const slipHref = (f: MediaRow) => (f.kind === "pdf" ? `/?pdf=${f.id}` : `/?poster=${f.id}`);

/**
 * The ⋯ menu of one file: use it on a slip, or delete it. It floats above the page (a portal
 * with fixed position), so the table's scroll box can't clip it; it opens upward near the
 * bottom of the screen. Closes on a click outside, Escape, scrolling or resizing.
 */
function ItemMenu({ name, use, busy, onDelete }: { name: string; use: string; busy: boolean; onDelete: () => void }) {
  const [at, setAt] = useState<{ top: number; left: number } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  function toggle() {
    if (at) return setAt(null);
    const r = button.current!.getBoundingClientRect();
    const below = r.bottom + 4 + MENU_H <= window.innerHeight;
    setAt({ top: below ? r.bottom + 4 : r.top - 4 - MENU_H, left: Math.max(8, r.right - MENU_W) });
  }

  useEffect(() => {
    if (!at) return;
    const close = () => setAt(null);
    const away = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!menu.current?.contains(t) && !button.current?.contains(t)) close();
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      close();
      button.current?.focus();
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    menu.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [at]);

  const item = "rounded-[7px] px-3 py-2 text-left text-[14px] no-underline hover:bg-[#eef3ef] focus:bg-[#eef3ef] focus:outline-none";
  return (
    <>
      <button ref={button} type="button" className="ib" aria-label={`${name} — আরও কাজ`} aria-expanded={at !== null} aria-haspopup="menu" onClick={toggle} disabled={busy}>
        {busy ? <span className="text-[12px]">…</span> : <Dots />}
      </button>
      {at &&
        createPortal(
          <div
            ref={menu}
            role="menu"
            aria-label={name}
            style={{ top: at.top, left: at.left, width: MENU_W }}
            className="fixed z-50 flex flex-col rounded-[10px] border border-[var(--color-border)] bg-white p-1 shadow-[0_8px_24px_rgba(22,33,28,.16)]"
          >
            <Link role="menuitem" href={use} className={`${item} text-[var(--color-ink)]`}>
              স্লিপে ব্যবহার
            </Link>
            <button
              type="button"
              role="menuitem"
              className={`${item} text-red-700 hover:!bg-[#fdecea] focus:!bg-[#fdecea]`}
              onClick={() => {
                setAt(null);
                onDelete();
              }}
            >
              মুছুন
            </button>
          </div>,
          document.body,
        )}
    </>
  );
}

export function MediaFiles({
  rows,
  total,
  page,
  size,
  digits,
  empty,
}: {
  rows: MediaRow[];
  total: number;
  page: number;
  size: number;
  digits: "bn" | "en";
  /** Shown instead of the files when nothing matches. */
  empty: string;
}) {
  const router = useRouter();
  const view = useMediaView();
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [dims, setDims] = useState<Record<string, string>>({});
  const drag = useFileDrop();
  const { landed } = useUploads();
  const n = (v: number) => fmtNumber(v, digits);

  // Each uploaded file shows up in the list at once.
  useEffect(() => {
    if (landed > 0) router.refresh();
  }, [landed, router]);

  const name = (f: MediaRow) => f.fileName ?? (f.kind === "pdf" ? "ভোটার তালিকা" : "ছবি");
  const tag = (f: MediaRow): Tag => {
    if (f.kind === "image") return { text: dims[f.id] ?? "ছবি", cls: "bg-[#eef3ef] text-[#3b4a42]" };
    if (f.scanned) return { text: `পড়া হয়েছে · ${n(f.voters ?? 0)} ভোটার`, cls: "bg-[var(--color-primary-tint)] text-[#0b5a41]" };
    if (f.failed) return { text: "তালিকা মেলেনি", cls: "bg-[var(--color-warning-bg)] text-[#8a4107]" };
    return { text: "পড়া হয়নি", cls: "bg-[#eef3ef] text-[#3b4a42]" };
  };
  const used = (f: MediaRow) =>
    f.lists === 0 ? "কোথাও ব্যবহৃত নয়" : f.kind === "pdf" ? `${n(f.lists)} টি স্লিপে ব্যবহৃত` : `${n(f.lists)} টি তালিকার পোস্টার`;
  const onImg = (id: string) => (e: React.SyntheticEvent<HTMLImageElement>) => {
    const { naturalWidth: w, naturalHeight: h } = e.currentTarget;
    if (w && h) setDims((d) => (d[id] ? d : { ...d, [id]: `${fmtDigits(w, digits)} × ${fmtDigits(h, digits)}` }));
  };

  async function remove(f: MediaRow) {
    setMessage(null);
    const inUse = `এই তালিকাটি ${n(f.lists)}টি স্লিপ-তালিকায় ব্যবহৃত। আগে সেগুলো মুছুন।`;
    if (f.kind === "pdf" && f.lists > 0) return setMessage(inUse);
    const ask = f.lists > 0 ? `ছবিটি ${n(f.lists)}টি তালিকার QR পাতা থেকেও সরে যাবে। মুছবেন?` : `“${name(f)}” মুছবেন?`;
    if (!window.confirm(ask)) return;
    setBusy(f.id);
    const r = await deleteFileAction(f.id).catch(() => null);
    setBusy(null);
    if (r?.ok || r?.reason === "not_found") return router.refresh();
    if (r?.reason === "in_use") return setMessage(`এই তালিকাটি ${n(r.lists ?? 1)}টি স্লিপ-তালিকায় ব্যবহৃত। আগে সেগুলো মুছুন।`);
    if (r?.reason === "rate_limited") return setMessage("অনেকবার চেষ্টা হয়েছে। কিছুক্ষণ পরে চেষ্টা করুন।");
    setMessage("মোছা যায়নি। আবার চেষ্টা করুন।");
  }

  return (
    <>
      <section aria-label="ফাইল — এখানে টেনে এনে ছাড়লে আপলোড হবে" className="relative flex flex-col gap-3.5 rounded-[14px] border-2 border-dashed border-[#c9d3cc] bg-white p-4">
        <UploadStrip digits={digits} />
        {message && (
          <p role="alert" className="text-[14px] text-red-700">
            {message}
          </p>
        )}

        {rows.length === 0 && <p className="sub py-10 text-center">{empty}</p>}

        {rows.length > 0 && view.mode === "grid" && (
          <ul className={`grid grid-cols-1 gap-3.5 min-[421px]:grid-cols-2 ${COLS[view.cols]}`}>
            {rows.map((f) => (
              <li key={f.id} className="flex flex-col overflow-hidden rounded-xl border border-[var(--color-border)] bg-white hover:border-[#8fa99a] hover:shadow-[0_2px_8px_rgba(22,33,28,.08)]">
                <div className={`relative flex aspect-[4/3] items-center justify-center border-b border-[#e6ebe7] ${f.kind === "pdf" ? "bg-[#f1f3f0]" : "bg-[#eef3ef]"}`}>
                  {f.kind === "pdf" ? (
                    <div aria-hidden="true" className="grid aspect-[210/297] w-[46%] grid-cols-3 gap-1 rounded-[3px] border border-[var(--color-border)] bg-white px-[7%] py-[8%] shadow-[0_2px_6px_rgba(22,33,28,.1)]">
                      {Array.from({ length: 9 }, (_, i) => (
                        <i key={i} className="h-3.5 rounded-[1px] bg-[#e6ebe7]" />
                      ))}
                    </div>
                  ) : (
                    // Presigned GET (5 min) from storage; next/image would proxy through the server.
                    // eslint-disable-next-line @next/next/no-img-element
                    f.url && <img src={f.url} alt="" loading="lazy" onLoad={onImg(f.id)} className="h-full w-full object-contain" />
                  )}
                  <span className="absolute left-2.5 top-2.5">
                    <Badge f={f} />
                  </span>
                </div>
                <div className="flex items-start gap-1.5 py-2.5 pl-3 pr-2">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[14px] font-semibold" title={name(f)}>
                      {name(f)}
                    </div>
                    <div className="text-[12px] text-[var(--color-muted)]">{[f.size, f.date, used(f)].filter(Boolean).join(" · ")}</div>
                    <div className="mt-1.5">
                      <Pill t={tag(f)} />
                    </div>
                  </div>
                  <ItemMenu name={name(f)} use={slipHref(f)} busy={busy === f.id} onDelete={() => remove(f)} />
                </div>
              </li>
            ))}
          </ul>
        )}

        {rows.length > 0 && view.mode === "list" && (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse">
              <thead>
                <tr className="text-left text-[13px] text-[var(--color-muted)]">
                  {["নাম", "তথ্য", "অবস্থা", "আকার", "আপলোড"].map((h) => (
                    <th key={h} scope="col" className="border-b border-[var(--color-border)] px-3 py-2 font-semibold">
                      {h}
                    </th>
                  ))}
                  <th scope="col" className="border-b border-[var(--color-border)] px-3 py-2">
                    <span className="sr-only">কাজ</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((f) => (
                  <tr key={f.id} className="text-[14px] hover:bg-[#fafbf9] [&>td]:border-b [&>td]:border-[#e6ebe7] [&>td]:px-3 [&>td]:py-2.5 [&>td]:align-middle">
                    <td>
                      <div className="flex items-center gap-2.5">
                        <span className={`inline-flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg text-[10px] font-bold ${f.kind === "pdf" ? "bg-[#f1f3f0] text-[#9a2a17]" : "bg-[#eef3ef] text-[#3b4a42]"}`}>
                          {f.kind === "pdf" ? (
                            "PDF"
                          ) : f.url ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={f.url} alt="" loading="lazy" onLoad={onImg(f.id)} className="h-full w-full object-cover" />
                          ) : (
                            "ছবি"
                          )}
                        </span>
                        <span className="max-w-[320px] truncate font-semibold" title={name(f)}>
                          {name(f)}
                        </span>
                      </div>
                    </td>
                    <td className="text-[var(--color-muted)]">{used(f)}</td>
                    <td>
                      <Pill t={tag(f)} />
                    </td>
                    <td className="whitespace-nowrap">{f.size ?? "—"}</td>
                    <td className="whitespace-nowrap text-[var(--color-muted)]">{f.date}</td>
                    <td className="whitespace-nowrap">
                      <div className="flex items-center justify-end gap-2">
                        <Link href={slipHref(f)} className="text-[14px] font-semibold">
                          স্লিপে ব্যবহার
                        </Link>
                        <ItemMenu name={name(f)} use={slipHref(f)} busy={busy === f.id} onDelete={() => remove(f)} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <p className="flex items-center justify-center gap-2 text-[13px] text-[var(--color-muted)]">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 16V4M7 9l5-5 5 5" />
          </svg>
          যেকোনো জায়গায় পিডিএফ বা ছবি (JPG, PNG, WebP) টেনে এনে ছাড়ুন — আপলোড শুরু হবে
        </p>

        {drag && <DropOverlay drag={drag} digits={digits} />}
      </section>

      <Pagination total={total} page={page} size={size} digits={digits} label="টি ফাইল" />
    </>
  );
}
