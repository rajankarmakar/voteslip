import type { Metadata } from "next";
import Link from "next/link";
import { PrintButton } from "@/components/PrintButton";
import { PressTable } from "@/components/PressTable";
import { requireUserOrNotFound } from "@/lib/auth";
import { getCandidate } from "@/lib/data/candidates";
import { getCompany } from "@/lib/data/company";
import { getSlipDesign } from "@/lib/data/designs";
import { pressSummary } from "@/lib/data/press";
import { getSettings } from "@/lib/data/settings";
import { LAYOUT_SPEC } from "@/lib/slips/layout";
import { fmtDhakaDate } from "@/lib/slips/serial";
import { fmtDigits, fmtNumber } from "@/lib/text";
import { parsePressFilters } from "@/lib/validation/press";

export const metadata: Metadata = { title: "প্রেস-রিপোর্ট" };

/** One printable A4 job sheet for the press: who ordered it, what, and how many sheets. */
export default async function PressPrintPage({ searchParams }: PageProps<"/press/print">) {
  const userId = await requireUserOrNotFound();
  const [design, settings, company] = await Promise.all([getSlipDesign(userId), getSettings(userId), getCompany(userId)]);
  const f = parsePressFilters(await searchParams, { layout: design.layout, paper: settings.paper });
  const [summary, candidate] = await Promise.all([
    pressSummary(userId, f),
    design.candidateId ? getCandidate(userId, design.candidateId) : undefined,
  ]);
  const d = design.digits;
  const n = (v: number) => fmtNumber(v, d);

  return (
    <>
      <div className="no-print flex flex-col gap-4">
        <Link href={`/press`} className="text-primary underline">
          ← প্রেস রিপোর্ট
        </Link>
        <div className="card flex flex-wrap items-center gap-4">
          <PrintButton />
          <p className="sub text-[13px]">প্রিন্ট উইন্ডোতে কাগজ A4, মার্জিন &quot;None&quot; রাখুন।</p>
        </div>
      </div>

      <div className="print-sheets">
        <section className="vs-page press-sheet">
          <header className="press-head">
            {company.logoUrl && (
              // Presigned R2 URL (5 min); next/image would proxy private images through the server.
              // eslint-disable-next-line @next/next/no-img-element
              <img src={company.logoUrl} alt="লোগো" className="press-logo" />
            )}
            <div>
              <div className="press-company">{company.name ?? "প্রতিষ্ঠানের নাম নেই"}</div>
              {company.address && <div>{company.address}</div>}
              {company.mobile && <div>মোবাইল: {fmtDigits(company.mobile, d)}</div>}
            </div>
          </header>

          <h1 className="press-title">প্রেস রিপোর্ট</h1>
          <dl className="press-meta">
            <dt>তারিখ</dt>
            <dd>{fmtDhakaDate(new Date(), d)}</dd>
            <dt>প্রার্থী</dt>
            <dd>{candidate ? `${candidate.name} (${candidate.position}${candidate.symbolName ? `, প্রতীক: ${candidate.symbolName}` : ""})` : "—"}</dd>
            <dt>ওয়ার্ড</dt>
            <dd>{f.ward == null ? "সব" : fmtDigits(String(f.ward).padStart(2, "0"), d)}</dd>
            <dt>ডিজাইন</dt>
            <dd>{LAYOUT_SPEC[f.layout].label}</dd>
            <dt>কাগজ</dt>
            <dd>{f.paper === "A3" ? "A3 (এক শিটে ২টি A4)" : "A4"}</dd>
          </dl>

          <PressTable summary={summary} digits={d} paper={f.paper} />

          <p className="press-total">
            মোট {n(summary.totals.total)} টি স্লিপ · মোট {n(summary.totals.pages)} {f.paper === "A3" ? "শিট A3" : "পাতা A4"}
          </p>
          <p className="press-note">যাচাই বাকি থাকা ভোটার এই হিসাবে নেই।</p>
        </section>
      </div>
    </>
  );
}
