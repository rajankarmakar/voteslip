"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { DocumentRow } from "@/lib/data/documents";
import { DOC_STATUS_LABEL, GENDER_LABEL } from "@/lib/labels";
import { documentHref } from "@/lib/links";
import { fmtDigits, fmtNumber } from "@/lib/text";
import { deleteDocumentsAction } from "./actions";
import { DeleteButton } from "./DeleteButton";

/** Header checkbox that can show "some selected" (indeterminate is a DOM property, not an attribute). */
function SelectAll(props: { checked: boolean; indeterminate: boolean; onChange: (v: boolean) => void; disabled: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = props.indeterminate;
  }, [props.indeterminate]);
  return (
    <input
      ref={ref}
      type="checkbox"
      className="size-4 accent-primary"
      aria-label="এই পাতার সব তালিকা নির্বাচন করুন"
      checked={props.checked}
      disabled={props.disabled}
      onChange={(e) => props.onChange(e.target.checked)}
    />
  );
}

/**
 * Documents table with row selection for bulk delete (this page only).
 * The page remounts it when the rows change, so a selection never carries over.
 */
export function DocumentsTable({ rows, digits }: { rows: DocumentRow[]; digits: "bn" | "en" }) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [armed, setArmed] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  const n = (v: number) => fmtNumber(v, digits);
  const ward = (w: number) => fmtDigits(String(w).padStart(2, "0"), digits);
  const all = rows.length > 0 && selected.size === rows.length;

  const toggle = (id: string, on: boolean) =>
    setSelected((s) => {
      const next = new Set(s);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  function bulkDelete() {
    start(async () => {
      const r = await deleteDocumentsAction([...selected]);
      setArmed(false);
      if (!r.ok) {
        setMessage({ ok: false, text: r.reason === "rate_limited" ? "অনেকবার মোছা হয়েছে। কিছুক্ষণ পরে চেষ্টা করুন।" : "মোছা যায়নি।" });
        return;
      }
      setSelected(new Set());
      setMessage({ ok: true, text: `${n(r.deleted)} টি তালিকা মুছে ফেলা হয়েছে` });
      router.refresh();
    });
  }

  return (
    <>
      {/* Only takes space while something is selected or a result is shown (no empty gap). */}
      <div className={selected.size > 0 || message ? "mb-3 flex min-h-11 flex-wrap items-center gap-3" : "sr-only"} aria-live="polite">
        {selected.size > 0 && (
          <>
            <span className="font-semibold">{n(selected.size)} টি নির্বাচিত</span>
            {armed ? (
              <>
                <button type="button" className="btn" style={{ background: "#B42318" }} disabled={pending} onClick={bulkDelete}>
                  {pending ? "মুছছে…" : `নিশ্চিত, ${n(selected.size)} টি তালিকা মুছুন`}
                </button>
                <button type="button" className="btn o" disabled={pending} onClick={() => setArmed(false)}>
                  বাতিল
                </button>
              </>
            ) : (
              <>
                <button type="button" className="btn o" style={{ color: "#B42318", borderColor: "#B42318" }} onClick={() => (setArmed(true), setMessage(null))}>
                  নির্বাচিত মুছুন
                </button>
                <button type="button" className="btn o" onClick={() => setSelected(new Set())}>
                  নির্বাচন বাতিল
                </button>
              </>
            )}
          </>
        )}
        {message && selected.size === 0 && (
          <span role="status" className={message.ok ? "text-primary" : "text-red-700"}>
            {message.text}
          </span>
        )}
      </div>

      <div className="tbl">
        <table>
          <thead>
            <tr>
              <th className="w-10">
                <SelectAll
                  checked={all}
                  indeterminate={selected.size > 0 && !all}
                  disabled={pending}
                  onChange={(on) => {
                    setArmed(false);
                    setSelected(on ? new Set(rows.map((r) => r.id)) : new Set());
                  }}
                />
              </th>
              <th>ফাইল</th>
              <th>ওয়ার্ড</th>
              <th>এলাকা</th>
              <th>লিঙ্গ</th>
              <th>পাতা</th>
              <th>ভোটার</th>
              <th>অবস্থা</th>
              <th>
                <span className="sr-only">কাজ</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((d) => {
              const st = DOC_STATUS_LABEL[d.status];
              const label = d.fileName || d.areaName || "তালিকা";
              // Uploaded lists go to OCR; processed lists go to review. Incomplete uploads can only be deleted.
              const view = documentHref(d.id, d.status);
              const isOn = selected.has(d.id);
              return (
                <tr key={d.id} style={isOn ? { background: "var(--color-primary-tint)" } : undefined}>
                  <td>
                    <input
                      type="checkbox"
                      className="size-4 accent-primary"
                      aria-label={`নির্বাচন করুন: ${label}`}
                      checked={isOn}
                      disabled={pending}
                      onChange={(e) => {
                        setArmed(false);
                        toggle(d.id, e.target.checked);
                      }}
                    />
                  </td>
                  <td className="max-w-64 truncate" title={d.fileName ?? undefined}>
                    {d.fileName || "—"}
                  </td>
                  <td>{d.wardNo == null ? "—" : ward(d.wardNo)}</td>
                  <td>{d.areaName || "—"}</td>
                  <td>{GENDER_LABEL[d.gender]}</td>
                  <td>{d.pageCount == null ? "—" : n(d.pageCount)}</td>
                  <td>{n(d.voterCount)}</td>
                  <td>
                    <span className={st.warn ? "tag w" : "tag"}>{st.text}</span>
                  </td>
                  <td className="whitespace-nowrap">
                    <span className="inline-flex gap-2">
                      {view && (
                        <Link className="btn o" href={view}>
                          দেখুন
                        </Link>
                      )}
                      <DeleteButton id={d.id} label={label} />
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
