import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUserOrNotFound } from "@/lib/auth";
import { getCandidate, listCandidates } from "@/lib/data/candidates";
import { getPreviewVoters, getSlipDesign } from "@/lib/data/designs";
import { getFormat, listFormats } from "@/lib/data/formats";
import { isSlipLayout, LAYOUT_SPEC, perPage, SLIP_LAYOUTS, type SlipLayout } from "@/lib/slips/layout";
import { slipSerial } from "@/lib/slips/serial";
import { SlipPage, type SlipVoter } from "@/lib/slips/templates";
import { candidateIdSchema } from "@/lib/validation/candidates";
import { DesignPicker } from "./DesignPicker";
import { PreviewScaler } from "./PreviewScaler";

// Shown until the user has a processed voter list. Fictional people.
const SAMPLE_VOTERS: SlipVoter[] = [
  { serialNo: 1, name: "মানিক মিয়া", voterNo: "1938627638252", father: "আব্দুল করিম", mother: "রহিমা খাতুন", address: "পূর্বপাড়া" },
  { serialNo: 2, name: "সবুজ মিয়া", voterNo: "1938627638253", father: "আব্দুর রহিম", mother: "জাহানারা বেগম", address: "পূর্বপাড়া" },
  { serialNo: 3, name: "রফিকুল ইসলাম", voterNo: "1938627638254", father: "নুরুল ইসলাম", mother: "সালেহা খাতুন", address: "মধ্যপাড়া" },
  { serialNo: 4, name: "জসিম উদ্দিন", voterNo: "1938627638255", father: "কামাল উদ্দিন", mother: "আমেনা বেগম", address: "মধ্যপাড়া" },
  { serialNo: 5, name: "হাবিবুর রহমান", voterNo: "1938627638256", father: "মতিউর রহমান", mother: "খাদিজা বেগম", address: "পশ্চিমপাড়া" },
  { serialNo: 6, name: "শাহ আলম", voterNo: "1938627638257", father: "আলী আকবর", mother: "ফাতেমা বেগম", address: "পশ্চিমপাড়া" },
];

/** ?candidate= / ?format=: a uuid, "none", or absent (→ fallback). Anything else is a 404. */
function pickParam(v: string | string[] | undefined, fallback: string | null): string | null {
  if (v === undefined) return fallback;
  if (v === "none") return null;
  const id = candidateIdSchema.safeParse(v);
  if (!id.success) notFound();
  return id.data;
}

// Design: design/screens/05-designs.html
// Query params preview a choice; "এই ডিজাইন ব্যবহার করুন" saves it.
export default async function DesignsPage({ searchParams }: PageProps<"/designs">) {
  const userId = await requireUserOrNotFound();
  const sp = await searchParams;
  const [saved, candidates, formats] = await Promise.all([
    getSlipDesign(userId),
    listCandidates(userId),
    listFormats(userId, true),
  ]);

  const layout: SlipLayout = isSlipLayout(sp.layout) ? sp.layout : saved.layout;
  const candidateId = pickParam(sp.candidate, saved.candidateId ?? candidates[0]?.id ?? null);
  const formatId = pickParam(sp.format, saved.formatId ?? formats[0]?.id ?? null);

  const [candidate, format, real] = await Promise.all([
    candidateId ? getCandidate(userId, candidateId) : null,
    formatId ? getFormat(userId, formatId) : null,
    getPreviewVoters(userId, perPage(layout)),
  ]);
  // Another user's id (or a deleted one) looks exactly like an unknown id.
  if ((candidateId && !candidate) || (formatId && !format)) notFound();

  const voters = real?.voters ?? SAMPLE_VOTERS.slice(0, perPage(layout));
  const slips = voters.map((voter, i) => ({
    voter,
    serial: slipSerial(saved.serialMode, saved.serialStart, i, voter.serialNo),
  }));
  const ctx = {
    candidate: candidate ?? null,
    format: format ?? null,
    digits: saved.digits,
    wardNo: real ? real.wardNo : 1,
    areaName: real ? real.areaName : null,
  };

  // An inactive format the user saved earlier still shows in the list.
  const formatOptions = formats.map((f) => ({ id: f.id, label: f.name }));
  if (format && !formats.some((f) => f.id === format.id)) formatOptions.push({ id: format.id, label: `${format.name} (নিষ্ক্রিয়)` });

  const href = (l: SlipLayout) => {
    const q = new URLSearchParams({ layout: l });
    if (typeof sp.candidate === "string") q.set("candidate", sp.candidate);
    if (typeof sp.format === "string") q.set("format", sp.format);
    return `/designs?${q}`;
  };
  const isSaved = layout === saved.layout && candidateId === saved.candidateId && formatId === saved.formatId;

  return (
    <>
      <div>
        <h1>স্লিপ ডিজাইন</h1>
        <p className="sub">লেআউট বেছে নিন, প্রিভিউ দেখুন</p>
      </div>

      <nav aria-label="লেআউট" className="flex flex-wrap gap-2">
        {SLIP_LAYOUTS.map((l) => (
          <Link
            key={l}
            href={href(l)}
            replace
            scroll={false}
            className={l === layout ? "chip on" : "chip"}
            aria-current={l === layout ? "page" : undefined}
          >
            {LAYOUT_SPEC[l].label}
          </Link>
        ))}
      </nav>

      <div className="card">
        <DesignPicker
          key={`${layout}|${candidateId}|${formatId}`}
          layout={layout}
          candidateId={candidateId}
          formatId={formatId}
          candidates={candidates.map((c) => ({ id: c.id, label: `${c.name} · ${c.position}` }))}
          formats={formatOptions}
          isSaved={isSaved}
        />
        {(candidates.length === 0 || formats.length === 0) && (
          <p className="sub mt-3">
            {candidates.length === 0 && (
              <>
                <Link href="/candidates" className="text-primary underline">
                  প্রার্থী যোগ করুন
                </Link>{" "}
              </>
            )}
            {formats.length === 0 && (
              <Link href="/formats" className="text-primary underline">
                ফরম্যাট যোগ করুন
              </Link>
            )}
          </p>
        )}
      </div>

      <div className="card">
        <h2>প্রিভিউ</h2>
        {!real && <p className="sub mb-3">নমুনা ভোটার দেখানো হচ্ছে। তালিকা প্রসেস করলে আপনার ভোটার দেখা যাবে।</p>}
        <PreviewScaler>
          <SlipPage layout={layout} slips={slips} ctx={ctx} />
        </PreviewScaler>
      </div>
    </>
  );
}
