"use client";

import { useActionState, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { FormatView } from "@/lib/data/formats";
import type { FormatTextField } from "@/lib/validation/formats";
import { deleteFormatAction, saveFormatAction, type SaveFormatState } from "./actions";

const FIELDS: { key: FormatTextField; label: string; max: number; example: string }[] = [
  { key: "header1", label: "হেডার ১", max: 200, example: "বিসমিল্লাহির রহমানির রাহিম" },
  { key: "header2", label: "হেডার ২", max: 200, example: "আসন্ন ০১ নং ইউনিয়ন পরিষদ নির্বাচনে" },
  { key: "body1", label: "বডি ১", max: 300, example: "প্রিয় ভোটার ভাই ও বোনেরা," },
  { key: "body2", label: "বডি ২", max: 300, example: "আপনার মূল্যবান ভোট দিন" },
  { key: "body3", label: "বডি ৩", max: 300, example: "" },
  { key: "footer1", label: "ফুটার ১", max: 200, example: "প্রচারে: ০১ নং ওয়ার্ডের জনগণ" },
  { key: "footer2", label: "ফুটার ২", max: 200, example: "" },
];

type Texts = Record<FormatTextField, string>;

/** How the texts sit on a slip; also used by the slip designs later. Plain text only. */
function Preview({ t }: { t: Texts }) {
  const empty = FIELDS.every((f) => !t[f.key].trim());
  return (
    <div className="slip flex-col items-center text-center" aria-label="স্লিপের লেখার প্রিভিউ">
      {empty && <span className="sub">লেখা দিলে এখানে দেখা যাবে</span>}
      {t.header1 && <b>{t.header1}</b>}
      {t.header2 && <span>{t.header2}</span>}
      {t.body1 && <span>{t.body1}</span>}
      {t.body2 && <b>{t.body2}</b>}
      {t.body3 && <span>{t.body3}</span>}
      {(t.footer1 || t.footer2) && <span className="mt-1 h-px w-full bg-ink/30" aria-hidden />}
      {t.footer1 && <small>{t.footer1}</small>}
      {t.footer2 && <small>{t.footer2}</small>}
    </div>
  );
}

export function FormatForm({ format, saved }: { format: FormatView | null; saved: boolean }) {
  const router = useRouter();
  const [state, action, pending] = useActionState<SaveFormatState, FormData>(saveFormatAction, null);
  const [texts, setTexts] = useState<Texts>(
    () => Object.fromEntries(FIELDS.map((f) => [f.key, format?.[f.key] ?? ""])) as Texts,
  );
  const [armed, setArmed] = useState(false);
  const [deleteFailed, setDeleteFailed] = useState(false);
  const [deleting, startDelete] = useTransition();
  // Controlled: React resets uncontrolled fields after a form action, even when it returns an error.
  const [name, setName] = useState(format?.name ?? "");
  const [isActive, setIsActive] = useState(format?.isActive ?? true);
  const header = FIELDS.slice(0, 2);
  const rest = FIELDS.slice(2);

  const input = (f: (typeof FIELDS)[number]) => (
    <label key={f.key} className="lbl">
      {f.label}
      <input
        className="in"
        type="text"
        name={f.key}
        maxLength={f.max}
        placeholder={f.example ? `যেমন: ${f.example}` : undefined}
        value={texts[f.key]}
        onChange={(e) => setTexts((t) => ({ ...t, [f.key]: e.target.value }))}
      />
    </label>
  );

  const message = state ?? (saved ? { ok: true, message: "সংরক্ষিত হয়েছে" } : null);

  return (
    <div className="row" style={{ alignItems: "flex-start" }}>
      <form action={action} className="card col flex flex-col gap-3" style={{ flex: 2, minWidth: 320 }}>
        <fieldset className="flex flex-col gap-3" disabled={pending || deleting}>
          <legend className="sr-only">ফরম্যাটের লেখা</legend>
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
          <div className="row">
            {header.map((f) => (
              <div key={f.key} className="col">
                {input(f)}
              </div>
            ))}
          </div>
          {rest.map(input)}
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

        <div className="flex flex-wrap items-center gap-4">
          <button className="btn" type="submit" disabled={pending || deleting}>
            {pending ? "সংরক্ষণ হচ্ছে…" : "সংরক্ষণ করুন"}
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

      <div className="card col">
        <h2>প্রিভিউ</h2>
        <Preview t={texts} />
      </div>
    </div>
  );
}
