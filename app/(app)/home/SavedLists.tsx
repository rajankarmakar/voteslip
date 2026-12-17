"use client";

import { Fragment, useEffect, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Pagination } from "@/components/Pagination";
import type { HomeRow } from "@/lib/data/lists";
import type { SlipDownload, SlipJobView } from "@/lib/data/slips";
import { useT } from "@/lib/i18n/client";
import type { ListSort } from "@/lib/validation/documents";
import { fmtDigits, fmtNumber } from "@/lib/text";
import { deleteListAction, requestSlipsAction, slipDownloadsAction, slipJobsAction } from "../actions";
import { ListEditor } from "./ListEditor";
import { scanError, scanList, scanning, type ScanProgress } from "./scan";

const POLL_MS = 2_000;
const td = "border-b border-[#efefea] p-3 align-top";

type Props = {
  rows: HomeRow[];
  /** When each list was made, already formatted on the server (so both renders agree). */
  dates: Record<string, string>;
  /** Column sorting: the current order and a link for each sortable column. */
  sort: { key: ListSort; dir: "asc" | "desc"; hrefs: Record<ListSort, string> };
  /** Shown instead of the table when nothing matches. */
  empty: string;
  jobs: Record<string, SlipJobView>;
  total: number;
  page: number;
  size: number;
  digits: "bn" | "en";
  ocrLang: "ben" | "ben+eng";
};

/** The generated-PDF list: every list, its slip PDF's state, and what can be done with it. */
export function SavedLists(p: Props) {
  const router = useRouter();
  const t = useT();
  const [jobs, setJobs] = useState(p.jobs);
  const [editing, setEditing] = useState<string | null>(null);
  const n = (v: number) => fmtNumber(v, p.digits);

  // New server data (router.refresh) replaces the polled state.
  const [seen, setSeen] = useState(p.jobs);
  if (seen !== p.jobs) {
    setSeen(p.jobs);
    setJobs(p.jobs);
  }

  // Poll while any list on screen is being made.
  const queued = Object.entries(jobs)
    .filter(([, j]) => j.state === "queued")
    .map(([id]) => id);
  const key = queued.join(",");
  useEffect(() => {
    if (!key) return;
    const t = setTimeout(async () => {
      const next = await slipJobsAction(key.split(",")).catch(() => null);
      setJobs((j) => ({ ...j, ...(next ?? {}) }));
    }, POLL_MS);
    return () => clearTimeout(t);
  }, [key, jobs]);

  if (p.total === 0) {
    return (
      <section aria-label={t.generated.tableLabel} className="card p-6">
        <p className="sub">{p.empty}</p>
      </section>
    );
  }

  const cols: { label: string; sort?: ListSort }[] = [
    { label: t.generated.colList, sort: "name" },
    { label: t.common.ward, sort: "ward" },
    { label: t.generated.colVoters, sort: "voters" },
    { label: t.generated.colDesign },
    { label: t.generated.colMade, sort: "date" },
    { label: t.generated.colPdf },
    { label: "" },
  ];

  return (
    <section aria-label={t.generated.tableLabel} className="card flex flex-col gap-3.5 overflow-hidden p-0">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[900px] border-collapse text-[15px]">
          <thead>
            <tr className="sub bg-[#fafbf9] text-left text-[13px]">
              {cols.map((c, i) => {
                const on = c.sort === p.sort.key;
                return (
                  <th
                    key={i}
                    scope="col"
                    className="border-b border-[var(--color-border)] px-3 py-2.5 font-semibold"
                    aria-sort={on ? (p.sort.dir === "asc" ? "ascending" : "descending") : undefined}
                  >
                    {c.sort ? (
                      <Link href={p.sort.hrefs[c.sort]} scroll={false} className="inline-flex items-center gap-1 text-[var(--color-muted)] no-underline hover:text-[var(--color-ink)]">
                        {c.label}
                        <span aria-hidden="true">{on ? (p.sort.dir === "asc" ? "↑" : "↓") : "↕"}</span>
                      </Link>
                    ) : (
                      c.label || <span className="sr-only">{t.common.actions}</span>
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {p.rows.map((r) => (
              <Fragment key={r.id}>
                <tr>
                  <td className={td}>
                    <div className="font-semibold">
                      {t.common.listTitle(r.areaName || r.fileName || t.common.list, r.gender)}
                    </div>
                    <div className="sub text-[13px]">{r.centerName || (r.areaName ? r.fileName : null) || t.generated.noCenter}</div>
                  </td>
                  <td className={td}>{r.wardNo ? fmtDigits(String(r.wardNo).padStart(2, "0"), p.digits) : "—"}</td>
                  <td className={td}>{r.voterCount ? n(r.voterCount) : "—"}</td>
                  <td className={td}>
                    <div>{t.common.designName(r.design)}</div>
                    <div className="sub text-[13px]">{t.common.perPageN(r.perPage)}</div>
                  </td>
                  <td className={`${td} sub whitespace-nowrap text-[14px]`}>{p.dates[r.id] ?? "—"}</td>
                  <td className={td}>
                    <PdfCell
                      row={r}
                      job={jobs[r.id] ?? { state: "unavailable" }}
                      digits={p.digits}
                      ocrLang={p.ocrLang}
                      onJob={(j) => setJobs((all) => ({ ...all, [r.id]: j }))}
                      onScanned={() => router.refresh()}
                    />
                  </td>
                  <td className={td}>
                    <RowActions
                      id={r.id}
                      editing={editing === r.id}
                      onEdit={() => setEditing(editing === r.id ? null : r.id)}
                      onDeleted={() => router.refresh()}
                    />
                  </td>
                </tr>
                {editing === r.id && (
                  <tr>
                    <td colSpan={7} className="border-b border-[#efefea] bg-[#fafaf8] p-4">
                      <ListEditor documentId={r.id} digits={p.digits} onClose={() => setEditing(null)} />
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      <div className="px-4">
        <Pagination total={p.total} page={p.page} size={p.size} digits={p.digits} label="lists" />
      </div>
      <p className="sub px-4 pb-4 text-[13px]">{t.generated.partsNote}</p>
    </section>
  );
}

function RowActions({ id, editing, onEdit, onDeleted }: { id: string; editing: boolean; onEdit: () => void; onDeleted: () => void }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  async function remove() {
    if (!window.confirm(t.generated.confirmDelete)) return;
    setBusy(true);
    const r = await deleteListAction(id).catch(() => null);
    setBusy(false);
    if (r?.ok) onDeleted();
    else window.alert(t.generated.deleteFailed);
  }
  return (
    <div className="flex gap-2">
      <button type="button" className="btn o px-3" onClick={onEdit} aria-expanded={editing}>
        {editing ? t.common.closeShort : t.common.edit}
      </button>
      <button type="button" className="btn o px-3" onClick={remove} disabled={busy}>
        {t.common.delete}
      </button>
    </div>
  );
}

const linkBtn =
  "inline-flex min-h-11 items-center rounded-lg border border-[var(--color-primary)] bg-white px-3.5 font-semibold text-[var(--color-primary)]";

function PdfCell({
  row,
  job,
  digits,
  ocrLang,
  onJob,
  onScanned,
}: {
  row: HomeRow;
  job: SlipJobView;
  digits: "bn" | "en";
  ocrLang: "ben" | "ben+eng";
  onJob: (j: SlipJobView) => void;
  onScanned: () => void;
}) {
  const t = useT();
  const active = useSyncExternalStore(scanning.subscribe, scanning.get, scanning.get);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [links, setLinks] = useState<SlipDownload[] | null>(null);
  const [scan, setScan] = useState<ScanProgress | null>(null);

  async function make() {
    setError(null);
    setLinks(null);
    setBusy(true);
    const r = await requestSlipsAction(row.id).catch(() => null);
    setBusy(false);
    if (!r) return setError(t.common.serverError);
    if (!r.ok) return setError(r.error === "rate_limited" ? t.common.rateLimited : t.common.makeFailed);
    onJob(r.job);
  }

  async function download() {
    setError(null);
    setBusy(true);
    const r = await slipDownloadsAction(row.id).catch(() => null);
    setBusy(false);
    if (!r) return setError(t.common.downloadLinkFailed);
    if (r.length === 1) window.location.assign(r[0].url);
    else setLinks(r);
  }

  async function read() {
    setError(null);
    try {
      await scanList(row.id, ocrLang, setScan);
    } catch (e) {
      setError(scanError(e, t));
    } finally {
      setScan(null);
      onScanned();
    }
  }

  const err = error && (
    <p role="alert" className="text-[13px] text-red-700">
      {error}
    </p>
  );

  // Not readable yet: being read here, never read, or the reading stopped half way.
  if (row.status !== "ocr_done" && row.status !== "failed") {
    if (scan || active.has(row.id)) {
      const line = scan?.k === "page" ? t.newSlip.readingPage(scan.pageNo, scan.numPages) : t.newSlip.reading;
      return <span className="sub text-[13px]" aria-live="polite">{line}</span>;
    }
    return (
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-[13px] text-[#45453f]">{t.generated.notRead}</span>
        <button type="button" className={linkBtn} onClick={read}>
          {t.generated.readList}
        </button>
        {err}
      </div>
    );
  }

  if (row.status === "failed") {
    return (
      <div className="flex flex-col gap-1">
        <span className="text-[13px] font-semibold text-[#8a4b00]">{t.generated.mismatch}</span>
        {row.problem && (
          <details className="text-[13px]">
            <summary className="cursor-pointer">{t.generated.seeWhy}</summary>
            {row.problem.split("\n").filter(Boolean).map((l) => (
              <p key={l} className="tag w mt-1">
                {l}
              </p>
            ))}
          </details>
        )}
        {scan ? (
          <span className="sub text-[13px]">{t.newSlip.reading}</span>
        ) : (
          <button type="button" className={`${linkBtn} self-start`} onClick={read}>
            {t.generated.readAgain}
          </button>
        )}
        {err}
      </div>
    );
  }

  switch (job.state) {
    case "queued": {
      const pct = job.parts ? Math.round((job.done / job.parts) * 100) : 0;
      return (
        <div className="flex items-center gap-3" aria-live="polite">
          <span className="text-[13px] text-[#45453f]">{t.common.making(pct)}</span>
          <span className="bar w-[120px]" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
            <i style={{ width: `${Math.max(4, pct)}%` }} />
          </span>
        </div>
      );
    }
    case "done":
      return (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-[13px] font-semibold text-[#1f6b3a]">
              {job.parts > 1 ? t.common.readyParts(job.parts) : t.common.ready}
            </span>
            {!links && (
              <button type="button" className={linkBtn} onClick={download} disabled={busy}>
                {t.common.download}
              </button>
            )}
          </div>
          {links && (
            <ul className="flex flex-col gap-1.5">
              {links.map((l) => (
                <li key={l.part}>
                  <a className={linkBtn} href={l.url} download={l.fileName}>
                    {t.common.partDownload(l.part + 1, fmtDigits((l.sizeBytes / 1048576).toFixed(1), digits))}
                  </a>
                </li>
              ))}
            </ul>
          )}
          {err}
        </div>
      );
    case "stale":
    case "failed":
    case "none":
      return (
        <div className="flex flex-wrap items-center gap-3">
          {job.state === "stale" && (
            <span className="text-[13px] font-semibold text-[#8a4b00]">{t.common.textChanged}</span>
          )}
          {job.state === "failed" && <span className="text-[13px] font-semibold text-red-700">{t.common.notMade}</span>}
          <button
            type="button"
            className="inline-flex min-h-11 items-center rounded-lg bg-[var(--color-primary)] px-3.5 font-semibold text-white"
            onClick={make}
            disabled={busy}
          >
            {job.state === "none" ? t.common.make : t.common.makeAgain}
          </button>
          {err}
        </div>
      );
    default:
      return <span className="sub text-[13px]">—</span>;
  }
}
