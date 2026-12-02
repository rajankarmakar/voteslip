import Link from "next/link";
import { requireUserOrNotFound } from "@/lib/auth";
import { listMedia } from "@/lib/data/files";
import { getSettings } from "@/lib/data/settings";
import { parsePaging } from "@/lib/pagination";
import { fmtBytes, fmtNumber } from "@/lib/text";
import { parseMediaFilters } from "@/lib/validation/media";
import { MediaFiles, type MediaRow } from "./MediaFiles";
import { MediaToolbar } from "./MediaToolbar";
import { UploadButton } from "./MediaUpload";

// "মিডিয়া" (approved design: artifact 3Dcy6v6yeqGXJzkKeNAMaJ, board Media): every PDF and poster
// image in the user's gallery, by kind, searched and sorted, all in the URL. Files can be added
// here too (button, or dropped anywhere on the page): they go into the gallery, no list is made.

const TABS = [
  { t: null, label: "সব" },
  { t: "pdf", label: "পিডিএফ" },
  { t: "image", label: "ছবি" },
] as const;

const uploadedOn = (d: Date, digits: "bn" | "en") =>
  new Intl.DateTimeFormat(digits === "bn" ? "bn-BD" : "en-GB", { day: "numeric", month: "short", timeZone: "Asia/Dhaka" }).format(d);

export default async function MediaPage({ searchParams }: PageProps<"/media">) {
  const userId = await requireUserOrNotFound();
  const params = await searchParams;
  const paging = parsePaging(params);
  const f = parseMediaFilters(params);
  const [{ digits }, media] = await Promise.all([getSettings(userId), listMedia(userId, paging, f)]);
  const n = (v: number) => fmtNumber(v, digits);

  // A tab keeps the search and order; it starts again at page 1.
  const tabHref = (t: string | null) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      const s = Array.isArray(v) ? v[0] : v;
      if (s && k !== "page" && k !== "t") q.set(k, s);
    }
    if (t) q.set("t", t);
    const s = q.toString();
    return s ? `/media?${s}` : "/media";
  };

  const rows: MediaRow[] = media.rows.map(({ createdAt, ...r }) => ({ ...r, date: uploadedOn(createdAt, digits), size: fmtBytes(r.sizeBytes, digits) }));
  const empty = f.q ? `“${f.q}” নামে কোনো ফাইল পাওয়া যায়নি।` : "এখনো কোনো ফাইল নেই। ভোটার তালিকার পিডিএফ বা পোস্টার ছবি আপলোড করুন।";

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1>মিডিয়া</h1>
          <p className="sub">ভোটার তালিকার পিডিএফ ও পোস্টার ছবি — একবার আপলোড, বারবার ব্যবহার</p>
        </div>
        <UploadButton />
      </div>

      <div className="flex flex-col gap-4">
        <nav aria-label="ফাইলের ধরন" className="flex gap-6 border-b border-[var(--color-border)]">
          {TABS.map((tab) => {
            const on = (f.t ?? null) === tab.t;
            return (
              <Link key={tab.label} href={tabHref(tab.t)} scroll={false} aria-current={on ? "true" : undefined} className="tab">
                {tab.label}
                <span className="font-normal text-[var(--color-muted)]">({n(media.counts[tab.t ?? "all"])})</span>
              </Link>
            );
          })}
        </nav>
        <MediaToolbar digits={digits} />
      </div>

      <MediaFiles rows={rows} total={media.total} page={media.page} size={paging.size} digits={digits} empty={empty} />
    </>
  );
}
