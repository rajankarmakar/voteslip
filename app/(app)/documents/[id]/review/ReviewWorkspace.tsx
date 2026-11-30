"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useVirtualizer } from "@tanstack/react-virtual";
import type { ReviewVoter } from "@/lib/data/review";
import { reviewReasonLabel } from "@/lib/labels";
import { fmtDigits, fmtNumber, toBnDigits } from "@/lib/text";
import { confirmAction, listVotersAction, saveVoterAction } from "./actions";
import { SourceCrop } from "./SourceCrop";

type Props = {
  documentId: string;
  status: "ocr_done" | "reviewed" | string;
  initialFlagged: number;
  total: number;
  digits: "bn" | "en";
};

const FIELDS = [
  { key: "name", label: "নাম", required: true },
  { key: "voterNo", label: "ভোটার নং", required: true },
  { key: "father", label: "পিতা / স্বামী" },
  { key: "mother", label: "মাতা" },
  { key: "profession", label: "পেশা" },
  { key: "dob", label: "জন্ম তারিখ", type: "date" },
  { key: "address", label: "ঠিকানা", multiline: true },
] as const;
type FieldKey = (typeof FIELDS)[number]["key"];

const ROW_H = 52;
const GRID = "64px minmax(140px,2fr) minmax(130px,1.3fr) minmax(120px,1.5fr) minmax(110px,1fr)";

export function ReviewWorkspace({ documentId, status: initialStatus, initialFlagged, total, digits }: Props) {
  const router = useRouter();
  const [rows, setRows] = useState<ReviewVoter[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [onlyFlagged, setOnlyFlagged] = useState(initialFlagged > 0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [status, setStatus] = useState(initialStatus);
  const [confirmMsg, setConfirmMsg] = useState<string | null>(null);
  const parentRef = useRef<HTMLDivElement>(null);
  const n = (v: number) => fmtNumber(v, digits);
  const serial = (v: number) => fmtDigits(String(v).padStart(3, "0"), digits);

  // Load every row (keyset pages of 500); the list is virtualized, so thousands are fine.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setLoadError(false);
      const all: ReviewVoter[] = [];
      let after = 0;
      for (;;) {
        const page = await listVotersAction({ documentId, afterSerial: after, onlyFlagged: false });
        if (cancelled) return;
        if (!page) {
          setLoadError(true);
          break;
        }
        all.push(...page.rows);
        if (!page.hasMore || page.rows.length === 0) break;
        after = page.rows[page.rows.length - 1].serialNo;
      }
      setRows(all);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [documentId]);

  const flaggedCount = rows.filter((r) => r.needsReview).length;
  const visible = useMemo(() => (onlyFlagged ? rows.filter((r) => r.needsReview) : rows), [rows, onlyFlagged]);
  const selected = rows.find((r) => r.id === selectedId) ?? null;

  // TanStack Virtual returns non-memoizable functions; the React Compiler skips this component (expected).
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: visible.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => ROW_H,
    overscan: 12,
  });

  const nextFlaggedAfter = useCallback(
    (serialNo: number, list: ReviewVoter[]) =>
      list.find((r) => r.needsReview && r.serialNo > serialNo) ?? list.find((r) => r.needsReview) ?? null,
    [],
  );

  function onSaved(row: ReviewVoter, goNext: boolean) {
    const updated = rows.map((r) => (r.id === row.id ? row : r));
    setRows(updated);
    if (goNext) {
      const next = nextFlaggedAfter(row.serialNo, updated);
      setSelectedId(next?.id ?? null);
      if (next) {
        const idx = (onlyFlagged ? updated.filter((r) => r.needsReview) : updated).findIndex((r) => r.id === next.id);
        if (idx >= 0) virtualizer.scrollToIndex(idx, { align: "center" });
      }
    }
  }

  async function confirmAll() {
    setConfirmMsg(null);
    const r = await confirmAction(documentId);
    if (!r) return setConfirmMsg("নিশ্চিত করা যায়নি।");
    setStatus(r.status);
    setRows((rs) => rs.map((x) => (x.needsReview ? x : { ...x, reviewed: true })));
    setConfirmMsg(
      r.flagged === 0 ? "সব ভোটার নিশ্চিত হয়েছে। এবার স্লিপ তৈরি করতে পারেন।" : `${n(r.flagged)}টি বক্স এখনো যাচাই বাকি।`,
    );
    router.refresh();
  }

  if (loadError) return <p className="text-red-700">ভোটার তালিকা লোড করা যায়নি।</p>;

  return (
    <>
      <div className="row items-start">
        <div className="card" style={{ flex: 3, minWidth: 360 }}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="!m-0">
              {onlyFlagged ? `যাচাই প্রয়োজন (${n(flaggedCount)}টি)` : `সব ভোটার (${n(rows.length)})`}
            </h2>
            <label className="lbl flex min-h-11 items-center gap-2">
              <input
                type="checkbox"
                checked={onlyFlagged}
                onChange={(e) => setOnlyFlagged(e.target.checked)}
                className="size-4 accent-primary"
              />
              শুধু যাচাই প্রয়োজন
            </label>
          </div>

          {loading ? (
            <p className="sub">লোড হচ্ছে… ({n(total)} জন)</p>
          ) : visible.length === 0 ? (
            <p className="sub">{onlyFlagged ? "যাচাই করার মতো কোনো বক্স নেই।" : "কোনো ভোটার নেই।"}</p>
          ) : (
            <div role="table" aria-label="ভোটার তালিকা" aria-rowcount={visible.length + 1} className="text-[14px]">
              <div
                role="row"
                className="grid border-b border-border px-2 py-2 font-semibold text-muted"
                style={{ gridTemplateColumns: GRID }}
              >
                <span role="columnheader">ক্রম</span>
                <span role="columnheader">নাম</span>
                <span role="columnheader">ভোটার নং</span>
                <span role="columnheader">পিতা</span>
                <span role="columnheader">অবস্থা</span>
              </div>
              <div ref={parentRef} style={{ height: "min(60vh, 640px)", overflow: "auto" }}>
                <div style={{ height: virtualizer.getTotalSize(), position: "relative" }}>
                  {virtualizer.getVirtualItems().map((vi) => {
                    const r = visible[vi.index];
                    const on = r.id === selectedId;
                    return (
                      <div
                        key={r.id}
                        role="row"
                        aria-rowindex={vi.index + 2}
                        aria-selected={on}
                        tabIndex={0}
                        onClick={() => setSelectedId(r.id)}
                        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), setSelectedId(r.id))}
                        className="grid cursor-pointer items-center border-b border-border px-2 hover:bg-primary-tint"
                        style={{
                          gridTemplateColumns: GRID,
                          position: "absolute",
                          top: 0,
                          left: 0,
                          right: 0,
                          height: ROW_H,
                          transform: `translateY(${vi.start}px)`,
                          background: on ? "var(--color-primary-tint)" : undefined,
                        }}
                      >
                        <span role="cell">{serial(r.serialNo)}</span>
                        <span role="cell" className="truncate">
                          {r.name ?? "—"}
                        </span>
                        <span role="cell" className="truncate tabular-nums">
                          {r.voterNo ? fmtDigits(r.voterNo, digits) : "—"}
                        </span>
                        <span role="cell" className="truncate">
                          {r.father ?? "—"}
                        </span>
                        <span role="cell">
                          {r.needsReview ? (
                            <span className="tag w" title={r.reviewReasons.map(reviewReasonLabel).join(", ")}>
                              দেখুন
                            </span>
                          ) : (
                            <span className="tag">{r.reviewed ? "নিশ্চিত" : "ঠিক আছে"}</span>
                          )}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="card col" style={{ flex: 2, minWidth: 320 }}>
          {selected ? (
            <VoterEditor
              key={selected.id}
              documentId={documentId}
              voter={selected}
              serial={serial(selected.serialNo)}
              onSaved={onSaved}
              onClose={() => setSelectedId(null)}
            />
          ) : (
            <div className="flex flex-col gap-3">
              <h2>সম্পাদনা</h2>
              <p className="sub">তালিকা থেকে একটি সারি বাছাই করুন। মূল পিডিএফের বক্স পাশে দেখাবে।</p>
              {flaggedCount > 0 && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    const first = rows.find((r) => r.needsReview);
                    if (first) setSelectedId(first.id);
                  }}
                >
                  প্রথম যাচাই-বাকি বক্স খুলুন
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn" onClick={confirmAll} disabled={loading || rows.length === 0}>
          সব নিশ্চিত করুন
        </button>
        {status === "reviewed" && <span className="tag">যাচাই সম্পন্ন</span>}
        {confirmMsg && (
          <span role="status" className={flaggedCount ? "text-[#8a4107]" : "text-primary"}>
            {confirmMsg}
          </span>
        )}
      </div>
    </>
  );
}

function VoterEditor(props: {
  documentId: string;
  voter: ReviewVoter;
  serial: string;
  onSaved: (row: ReviewVoter, goNext: boolean) => void;
  onClose: () => void;
}) {
  const { voter } = props;
  const [values, setValues] = useState<Record<FieldKey, string>>({
    name: voter.name ?? "",
    voterNo: voter.voterNo ? toBnDigits(voter.voterNo) : "",
    father: voter.father ?? "",
    mother: voter.mother ?? "",
    profession: voter.profession ?? "",
    dob: voter.dob ?? "",
    address: voter.address ?? "",
  });
  const [bad, setBad] = useState<string[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function save(goNext: boolean) {
    setSaving(true);
    setMsg(null);
    const r = await saveVoterAction({ documentId: props.documentId, voterId: voter.id, ...values });
    setSaving(false);
    if (r.ok) {
      setBad([]);
      props.onSaved(r.row as ReviewVoter, goNext);
      if (!goNext) setMsg("সংরক্ষিত হয়েছে");
    } else if (r.error === "invalid") {
      setBad(r.fields ?? []);
      setMsg("লাল চিহ্নিত ঘর ঠিক করুন।");
    } else {
      setMsg(r.error === "rate_limited" ? "অনেকবার সংরক্ষণ হয়েছে। একটু পরে চেষ্টা করুন।" : "সংরক্ষণ করা যায়নি।");
    }
  }

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        save(true);
      }}
    >
      <div className="flex items-center justify-between">
        <h2 className="!m-0">ক্রমিক {props.serial}</h2>
        <button type="button" className="btn o" onClick={props.onClose} aria-label="বন্ধ করুন">
          ✕
        </button>
      </div>
      {voter.needsReview && voter.reviewReasons.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {voter.reviewReasons.map((c) => (
            <span key={c} className="tag w">
              {reviewReasonLabel(c)}
            </span>
          ))}
        </div>
      )}
      <SourceCrop documentId={props.documentId} pageNo={voter.pageNo} bbox={voter.bbox} />
      {FIELDS.map((f) => {
        const invalid = bad.includes(f.key);
        const common = {
          className: "in",
          name: f.key,
          value: values[f.key],
          "aria-invalid": invalid || undefined,
          style: invalid ? { borderColor: "#B42318", outlineColor: "#B42318" } : undefined,
          onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
            setValues((v) => ({ ...v, [f.key]: e.target.value })),
        };
        return (
          <label key={f.key} className="lbl">
            {f.label}
            {"required" in f && f.required ? " *" : ""}
            {"multiline" in f && f.multiline ? (
              <textarea {...common} rows={2} maxLength={400} />
            ) : (
              <input
                {...common}
                type={"type" in f ? f.type : "text"}
                inputMode={f.key === "voterNo" ? "numeric" : undefined}
                maxLength={f.key === "voterNo" ? 30 : 150}
              />
            )}
          </label>
        );
      })}
      <div className="flex flex-wrap items-center gap-2">
        <button className="btn" type="submit" disabled={saving}>
          সংরক্ষণ ও পরের
        </button>
        <button className="btn o" type="button" disabled={saving} onClick={() => save(false)}>
          সংরক্ষণ
        </button>
        {msg && (
          <span role="status" className={bad.length ? "text-red-700" : "text-primary"}>
            {msg}
          </span>
        )}
      </div>
    </form>
  );
}
