"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import type { SlipDownload, SlipJobView } from "@/lib/data/slips";
import { fmtDigits, fmtNumber } from "@/lib/text";
import { requestSlipsAction, slipDownloadsAction, slipJobsAction } from "../actions";
import { current, type CurrentMade } from "./current";

const POLL_MS = 2_000;
const TICK_MS = 60_000;

/** "এইমাত্র", "১০ মিনিট আগে", "২ ঘণ্টা আগে". */
function ago(at: number, now: number, digits: "bn" | "en") {
  const min = Math.floor((now - at) / 60_000);
  if (min < 1) return "এইমাত্র";
  if (min < 60) return `${fmtNumber(min, digits)} মিনিট আগে`;
  return `${fmtNumber(Math.floor(min / 60), digits)} ঘণ্টা আগে`;
}

const clock = (at: number) =>
  new Intl.DateTimeFormat("bn-BD", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Dhaka" }).format(at);

/**
 * "এখনকার তৈরি": only the PDFs asked for from this tab, with live progress and the download.
 * Every earlier PDF stays in the full list. Approved design: artifact 3Dcy6v6yeqGXJzkKeNAMaJ, board Main.
 */
export function CurrentGeneration({ digits }: { digits: "bn" | "en" }) {
  const items = useSyncExternalStore(current.subscribe, current.get, current.server);
  const [jobs, setJobs] = useState<Record<string, SlipJobView>>({});
  const [now, setNow] = useState(() => Date.now());

  // Once a minute: refresh "N মিনিট আগে" and drop items past their 3 hours.
  useEffect(() => {
    const t = setInterval(() => {
      setNow(Date.now());
      current.prune();
    }, TICK_MS);
    return () => clearInterval(t);
  }, []);

  // Ask for the state of any item not known yet, then keep asking while one is being made.
  const ids = items.map((i) => i.documentId);
  const pending = ids.filter((id) => !jobs[id] || jobs[id].state === "queued");
  const key = pending.join(",");
  const first = pending.some((id) => !jobs[id]);
  useEffect(() => {
    if (!key) return;
    const t = setTimeout(
      async () => {
        const next = await slipJobsAction(key.split(",")).catch(() => null);
        if (next) setJobs((j) => ({ ...j, ...next }));
      },
      first ? 0 : POLL_MS,
    );
    return () => clearTimeout(t);
  }, [key, first, jobs]);

  return (
    <section aria-labelledby="cur-h" className="card flex flex-col gap-3 px-[22px]">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 id="cur-h" className="!mb-0 text-lg font-bold">
          এখনকার তৈরি
        </h2>
        <span className="flex flex-wrap items-baseline gap-3">
          <span className="sub text-[13px]">গত ৩ ঘণ্টার শেষ ৩টি — আগেরগুলো “তৈরি পিডিএফ” মেনুতে</span>
          {items.length > 0 && (
            <button type="button" className="text-[13px] font-semibold text-[var(--color-primary)] underline-offset-2 hover:underline" onClick={current.clear}>
              সব সরান
            </button>
          )}
        </span>
      </div>
      {items.length === 0 ? (
        <p className="sub text-[14px]">এখনো কিছু তৈরি হয়নি। নিচে ভোটার তালিকা দিয়ে “পিডিএফ তৈরি করুন” চাপুন — এখানে অগ্রগতি দেখা যাবে।</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {items.map((item) => (
            <li key={item.documentId}>
              <Row
                item={item}
                job={jobs[item.documentId]}
                digits={digits}
                when={ago(item.at, Math.max(now, item.at), digits)}
                onJob={(j) => setJobs((all) => ({ ...all, [item.documentId]: j }))}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const outline =
  "inline-flex min-h-11 items-center gap-2 rounded-lg border border-[var(--color-primary)] bg-white px-3.5 font-semibold text-[var(--color-primary)] hover:bg-[var(--color-primary-tint)]";

function Row({
  item,
  job,
  digits,
  when,
  onJob,
}: {
  item: CurrentMade;
  job: SlipJobView | undefined;
  digits: "bn" | "en";
  /** When it was asked for, e.g. "১০ মিনিট আগে". */
  when: string;
  onJob: (j: SlipJobView) => void;
}) {
  const n = (v: number) => fmtNumber(v, digits);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [links, setLinks] = useState<SlipDownload[] | null>(null);

  const facts = [
    item.centerName || null,
    item.wardNo != null ? `ওয়ার্ড ${fmtDigits(String(item.wardNo).padStart(2, "0"), digits)}` : null,
    item.voters != null ? `${n(item.voters)} ভোটার` : null,
    `প্রতি পাতায় ${item.perPage === 6 ? "৬টি" : "৪টি"}`,
  ].filter(Boolean);

  async function download() {
    setError(null);
    setBusy(true);
    const r = await slipDownloadsAction(item.documentId).catch(() => null);
    setBusy(false);
    if (!r) return setError("ডাউনলোড লিংক তৈরি করা যায়নি।");
    if (r.length === 1) window.location.assign(r[0].url);
    else setLinks(r);
  }

  async function remake() {
    setError(null);
    setBusy(true);
    const r = await requestSlipsAction(item.documentId).catch(() => null);
    setBusy(false);
    if (!r?.ok) return setError(r?.error === "rate_limited" ? "অনেকবার চেষ্টা হয়েছে। পরে চেষ্টা করুন।" : "তৈরি করা যায়নি।");
    onJob(r.job);
  }

  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-[10px] bg-[var(--color-ground)] px-4 py-3.5">
      <div className="min-w-0 flex-[1_1_260px]">
        <div className="flex flex-wrap items-baseline gap-x-2.5">
          <span className="font-semibold">{item.title}</span>
          <time
            dateTime={new Date(item.at).toISOString()}
            title={clock(item.at)}
            className="inline-flex items-center gap-1 self-center rounded-full bg-[#e8f0fb] px-2.5 py-0.5 text-[12px] font-semibold text-[#1f4f8a]"
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="9" />
              <path d="M12 7v5l3 2" />
            </svg>
            {when}
          </time>
        </div>
        <div className="sub text-[13px]">{facts.join(" · ")}</div>
      </div>
      <div className="flex flex-[1_1_260px] flex-wrap items-center gap-3">
        <Status job={job} digits={digits} />
        {job?.state === "done" && !links && (
          <button type="button" className="btn gap-2" onClick={download} disabled={busy}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 4v12M7 11l5 5 5-5M4 20h16" />
            </svg>
            ডাউনলোড
          </button>
        )}
        {(job?.state === "failed" || job?.state === "stale" || job?.state === "none") && (
          <button type="button" className={outline} onClick={remake} disabled={busy}>
            আবার তৈরি করুন
          </button>
        )}
        <button type="button" className="ib ml-auto" aria-label={`${item.title} — এখান থেকে সরান`} title="এখান থেকে সরান (পিডিএফ থাকবে “তৈরি পিডিএফ” মেনুতে)" onClick={() => current.remove(item.documentId)}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>
      {links && (
        <ul className="flex w-full flex-wrap gap-2">
          {links.map((l) => (
            <li key={l.part}>
              <a className={outline} href={l.url} download={l.fileName}>
                অংশ {n(l.part + 1)} ডাউনলোড ({fmtDigits((l.sizeBytes / 1048576).toFixed(1), digits)} MB)
              </a>
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p role="alert" className="w-full text-[13px] text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

function Status({ job, digits }: { job: SlipJobView | undefined; digits: "bn" | "en" }) {
  const n = (v: number) => fmtNumber(v, digits);
  if (!job) return <span className="sub text-[13px]">দেখা হচ্ছে…</span>;
  switch (job.state) {
    case "queued": {
      const pct = job.parts ? Math.round((job.done / job.parts) * 100) : 0;
      return (
        <span className="flex flex-1 items-center gap-3" aria-live="polite">
          <span className="whitespace-nowrap text-[13px] text-[#45453f]">তৈরি হচ্ছে {n(pct)}%</span>
          <span className="bar min-w-[100px] flex-1" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
            <i style={{ width: `${Math.max(4, pct)}%` }} />
          </span>
        </span>
      );
    }
    case "done":
      return <span className="tag font-semibold">প্রস্তুত{job.parts > 1 ? ` · ${n(job.parts)}টি অংশ` : ""}</span>;
    case "stale":
      return <span className="text-[13px] font-semibold text-[#8a4b00]">লেখা বদলেছে</span>;
    case "failed":
      return <span className="text-[13px] font-semibold text-red-700">তৈরি হয়নি</span>;
    case "none":
      return <span className="sub text-[13px]">এখনো চাওয়া হয়নি</span>;
    default:
      return <span className="sub text-[13px]">তালিকাটি আর নেই</span>;
  }
}
