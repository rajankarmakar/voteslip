import Link from "next/link";
import { requireUserOrNotFound } from "@/lib/auth";
import { listWards } from "@/lib/data/documents";
import { listSavedLists } from "@/lib/data/lists";
import { getSettings } from "@/lib/data/settings";
import { getSlipJobs } from "@/lib/data/slips";
import { parsePaging } from "@/lib/pagination";
import { fmtNumber } from "@/lib/text";
import { LIST_SORTS, parseListFilters, type ListSort, type ListState } from "@/lib/validation/documents";
import { SavedLists } from "../home/SavedLists";
import { ListToolbar } from "./ListToolbar";

// "তৈরি পিডিএফ" (approved design: artifact 3Dcy6v6yeqGXJzkKeNAMaJ, board Generated): every saved
// list and its slip PDF, with search, filters, sorting and pagination, all in the URL.

const CHIPS: { st: ListState | null; label: string; dot: string }[] = [
  { st: null, label: "সব", dot: "#8fa99a" },
  { st: "done", label: "প্রস্তুত", dot: "#1f8a4c" },
  { st: "making", label: "তৈরি হচ্ছে", dot: "#2f7fc1" },
  { st: "none", label: "পিডিএফ হয়নি", dot: "#d98a1c" },
  { st: "problem", label: "সমস্যা", dot: "#d64532" },
];

const madeAt = (d: Date, digits: "bn" | "en") =>
  new Intl.DateTimeFormat(digits === "bn" ? "bn-BD" : "en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Asia/Dhaka",
  }).format(d);

export default async function GeneratedPage({ searchParams }: PageProps<"/generated">) {
  const userId = await requireUserOrNotFound();
  const params = await searchParams;
  const paging = parsePaging(params);
  const f = parseListFilters(params);
  const [settings, lists, wards] = await Promise.all([getSettings(userId), listSavedLists(userId, paging, f), listWards(userId)]);
  const jobs = await getSlipJobs(userId, lists.rows.map((r) => r.id));
  const { digits, ocrLang } = settings;
  const n = (v: number) => fmtNumber(v, digits);

  // Links keep every other filter; a new filter or order starts again at page 1.
  const href = (patch: Record<string, string | null>) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      const s = Array.isArray(v) ? v[0] : v;
      if (s && k !== "page") q.set(k, s);
    }
    for (const [k, v] of Object.entries(patch)) {
      if (v) q.set(k, v);
      else q.delete(k);
    }
    const s = q.toString();
    return s ? `/generated?${s}` : "/generated";
  };
  const sortHrefs = Object.fromEntries(
    LIST_SORTS.map((k) => {
      const dir = f.sort === k ? (f.dir === "asc" ? "desc" : "asc") : k === "name" ? "asc" : "desc";
      return [k, href({ sort: k === "date" ? null : k, dir: k === "date" && dir === "desc" ? null : dir })];
    }),
  ) as Record<ListSort, string>;
  const filtered = Boolean(f.q || f.ward || f.gender || f.since || f.st);

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1>তৈরি পিডিএফ</h1>
          <p className="sub">আগে তৈরি সব স্লিপ পিডিএফ — লেখা বা পোস্টার না বদলালে আগের পিডিএফ-ই আবার ডাউনলোড হয়</p>
        </div>
        <Link href="/" className="btn gap-2 no-underline">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M12 5v14M5 12h14" />
          </svg>
          নতুন স্লিপ
        </Link>
      </div>

      <div className="card flex flex-col gap-3 p-3.5">
        <ListToolbar wards={wards} digits={digits} />
        <nav aria-label="পিডিএফের অবস্থা" className="flex flex-wrap gap-2">
          {CHIPS.map((c) => {
            const on = (f.st ?? null) === c.st;
            return (
              <Link
                key={c.label}
                href={href({ st: c.st })}
                scroll={false}
                aria-current={on ? "true" : undefined}
                className={`inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3.5 text-[14px] no-underline ${
                  on ? "border-[var(--color-ink)] bg-[var(--color-ink)] font-semibold text-white" : "border-[var(--color-border)] bg-white text-[#3b4a42] hover:border-[#8fa99a]"
                }`}
              >
                <i className="h-2 w-2 rounded-full" style={{ background: c.dot }} />
                {c.label}
                <span className="opacity-75">{n(lists.counts[c.st ?? "all"])}</span>
              </Link>
            );
          })}
        </nav>
      </div>

      <SavedLists
        rows={lists.rows}
        jobs={jobs}
        total={lists.total}
        page={lists.page}
        size={paging.size}
        digits={digits}
        ocrLang={ocrLang}
        dates={Object.fromEntries(lists.rows.map((r) => [r.id, madeAt(r.createdAt, digits)]))}
        sort={{ key: f.sort, dir: f.dir, hrefs: sortHrefs }}
        empty={filtered ? "এই ফিল্টারে কোনো তালিকা নেই।" : "এখনো কোনো তালিকা নেই। ড্যাশবোর্ডে একটি ভোটার তালিকা দিন।"}
      />
    </>
  );
}
