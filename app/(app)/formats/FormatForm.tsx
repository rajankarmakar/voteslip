"use client";

import { useActionState, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Poster } from "@/components/Poster";
import type { FormatView } from "@/lib/data/formats";
import { DEFAULT_POSTER_TEXTS, POSTER_FIELDS, type ImageColor, type PosterField, type PosterTexts } from "@/lib/poster/fields";
import { deleteFormatAction, saveFormatAction, type SaveFormatState } from "./actions";

export type PreviewCandidate = { name: string; photoUrl: string | null; symbolUrl: string | null } | null;

/**
 * Format setup = the campaign poster's texts. The preview on the right is the same
 * <Poster> drawing used on every slip and in the poster print, so it matches 100%.
 */
export function FormatForm({
  format,
  saved,
  candidate,
}: {
  format: FormatView | null;
  saved: boolean;
  /** From প্রার্থী সেটআপ: name, photo and symbol on the poster. null → sample name + placeholders. */
  candidate: PreviewCandidate;
}) {
  const router = useRouter();
  const [state, action, pending] = useActionState<SaveFormatState, FormData>(saveFormatAction, null);
  // Controlled: React resets uncontrolled fields after a form action, even when it returns an error.
  // A new format starts from the sample poster's texts.
  const [texts, setTexts] = useState<PosterTexts>(() =>
    format ? (Object.fromEntries(POSTER_FIELDS.map((f) => [f.key, format[f.key] ?? ""])) as PosterTexts) : { ...DEFAULT_POSTER_TEXTS },
  );
  const [name, setName] = useState(format?.name ?? "");
  const [isActive, setIsActive] = useState(format?.isActive ?? true);
  const [imageColor, setImageColor] = useState<ImageColor>(format?.imageColor ?? "bw");
  const [armed, setArmed] = useState(false);
  const [deleteFailed, setDeleteFailed] = useState(false);
  const [deleting, startDelete] = useTransition();

  const set = (key: PosterField, value: string) => setTexts((t) => ({ ...t, [key]: value }));
  const message = state ?? (saved ? { ok: true, message: "সংরক্ষিত হয়েছে" } : null);

  return (
    <div className="row" style={{ alignItems: "flex-start" }}>
      <form id="format-form" action={action} className="card col flex flex-col gap-3" style={{ flex: 1, minWidth: 320 }}>
        <fieldset className="flex flex-col gap-3" disabled={pending || deleting}>
          <legend className="sr-only">পোস্টারের লেখা</legend>
          {format && <input type="hidden" name="id" value={format.id} />}
          <label className="lbl">
            ফরম্যাটের নাম
            <input
              className="in"
              type="text"
              name="name"
              maxLength={80}
              required
              placeholder="যেমন: ইউপি নির্বাচন ২০২৭"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>

          {POSTER_FIELDS.map((f) => (
            <label key={f.key} className="lbl">
              {f.label}
              {"multiline" in f && f.multiline ? (
                <textarea
                  className="in"
                  name={f.key}
                  rows={3}
                  maxLength={f.max}
                  value={texts[f.key] ?? ""}
                  onChange={(e) => set(f.key, e.target.value)}
                />
              ) : (
                <input
                  className="in"
                  type="text"
                  name={f.key}
                  maxLength={f.max}
                  value={texts[f.key] ?? ""}
                  onChange={(e) => set(f.key, e.target.value)}
                />
              )}
              {"hint" in f && <span className="sub mt-1 block text-[13px] font-normal">{f.hint}</span>}
            </label>
          ))}

          <label className="lbl flex min-h-11 flex-row items-center gap-2">
            <input
              type="checkbox"
              name="isActive"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="size-4 accent-primary"
            />
            এই ফরম্যাট সক্রিয়
          </label>
        </fieldset>

        <div className="flex flex-wrap items-center gap-3">
          <button className="btn" type="submit" disabled={pending || deleting}>
            {pending ? "সংরক্ষণ হচ্ছে…" : "সংরক্ষণ করুন"}
          </button>
          <button type="button" className="btn o" disabled={pending || deleting} onClick={() => setTexts({ ...DEFAULT_POSTER_TEXTS })}>
            নমুনা লেখা ফিরিয়ে আনুন
          </button>
          {format &&
            (armed ? (
              <span className="inline-flex items-center gap-2">
                <button
                  type="button"
                  className="btn"
                  style={{ background: "#B42318" }}
                  disabled={deleting}
                  onClick={() =>
                    startDelete(async () => {
                      const r = await deleteFormatAction(format.id);
                      if (!r.ok) return setDeleteFailed(true);
                      router.replace("/formats");
                      router.refresh();
                    })
                  }
                >
                  {deleting ? "মুছছে…" : "নিশ্চিত, মুছুন"}
                </button>
                <button type="button" className="btn o" disabled={deleting} onClick={() => setArmed(false)}>
                  বাতিল
                </button>
              </span>
            ) : (
              <button type="button" className="btn o" disabled={pending} onClick={() => setArmed(true)}>
                ফরম্যাট মুছুন
              </button>
            ))}
          <p role="status" aria-live="polite" className={message?.ok === false || deleteFailed ? "text-red-700" : "text-primary"}>
            {deleteFailed ? "মোছা যায়নি" : message?.message}
          </p>
        </div>
      </form>

      <div className="card col" style={{ flex: 1.3, minWidth: 360, position: "sticky", top: 16 }}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="!mb-0">প্রিভিউ</h2>
          {/* Saved with the format (form="format-form"): the slips and the poster print use it too. */}
          <div role="radiogroup" aria-label="ছবি ও প্রতীকের রং" className="seg">
            {(
              [
                ["bw", "সাদা-কালো"],
                ["color", "রঙিন"],
              ] as const
            ).map(([value, label]) => (
              <label key={value} className={imageColor === value ? "seg-opt on" : "seg-opt"}>
                <input
                  type="radio"
                  form="format-form"
                  name="imageColor"
                  value={value}
                  checked={imageColor === value}
                  onChange={() => setImageColor(value)}
                  className="sr-only"
                />
                {label}
              </label>
            ))}
          </div>
          {format && (
            <Link className="btn o" href={`/formats/print?id=${format.id}`}>
              পোস্টার প্রিন্ট
            </Link>
          )}
        </div>
        <Poster
          texts={texts}
          name={candidate?.name ?? null}
          photoUrl={candidate?.photoUrl ?? null}
          symbolUrl={candidate?.symbolUrl ?? null}
          imageColor={imageColor}
          uid="preview"
          className="border border-border"
        />
        <p className="sub mt-2 text-[13px]">
          {candidate
            ? `নাম, ছবি ও প্রতীক: ${candidate.name} (প্রার্থী সেটআপ থেকে)। `
            : "প্রার্থী যোগ করলে নমুনা নামের জায়গায় প্রার্থীর নাম, ছবি ও প্রতীক দেখাবে। "}
          ছবি ও প্রতীকের রং বদলে সংরক্ষণ করলে স্লিপে ও প্রিন্টেও সেই রং ছাপা হবে। স্লিপে ও প্রিন্টে এই পোস্টারই হুবহু ছাপা হবে।
          {!candidate && (
            <>
              {" "}
              <Link href="/candidates" className="text-primary underline">
                প্রার্থী সেটআপ
              </Link>
            </>
          )}
        </p>
      </div>
    </div>
  );
}
