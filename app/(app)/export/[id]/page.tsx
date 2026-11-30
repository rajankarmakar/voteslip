import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUserOrNotFound } from "@/lib/auth";
import { getCandidate } from "@/lib/data/candidates";
import { getSlipDesign } from "@/lib/data/designs";
import { countExportVoters, getExport, listExportVoters, PART_SIZE } from "@/lib/data/export";
import { getFormat } from "@/lib/data/formats";
import { exportLabel } from "@/lib/slips/label";
import { LAYOUT_SPEC, paginate, perPage } from "@/lib/slips/layout";
import { slipSerial } from "@/lib/slips/serial";
import { SlipPage } from "@/lib/slips/templates";
import { fmtNumber } from "@/lib/text";
import { exportIdSchema, exportPartSchema } from "@/lib/validation/export";
import { PrintButton } from "@/components/PrintButton";

// The tab title becomes the suggested PDF file name in most browsers.
export async function generateMetadata({ params, searchParams }: PageProps<"/export/[id]">): Promise<Metadata> {
  const userId = await requireUserOrNotFound();
  const id = exportIdSchema.safeParse((await params).id);
  const exp = id.success ? await getExport(userId, id.data) : undefined;
  if (!exp) return {};
  const part = exportPartSchema.parse((await searchParams).part);
  const { digits } = await getSlipDesign(userId);
  return { title: `${exportLabel(exp.filters, digits)}${part > 1 ? `-${fmtNumber(part, digits)}` : ""}` };
}

/** Print view for one export (spec §11): A4 sheets, print CSS, chunks of PART_SIZE slips. */
export default async function ExportPrintPage({ params, searchParams }: PageProps<"/export/[id]">) {
  const userId = await requireUserOrNotFound();
  const id = exportIdSchema.safeParse((await params).id);
  if (!id.success) notFound();
  const exp = await getExport(userId, id.data);
  if (!exp) notFound(); // another user's export looks exactly like an unknown id

  const design = await getSlipDesign(userId);
  const f = exp.filters;
  const total = await countExportVoters(userId, f);
  const parts = Math.max(1, Math.ceil(total / PART_SIZE));
  const part = Math.min(exportPartSchema.parse((await searchParams).part), parts);
  const offset = (part - 1) * PART_SIZE;

  const [voters, candidate, format] = await Promise.all([
    listExportVoters(userId, f, offset, PART_SIZE),
    // A candidate/format deleted since then just leaves that part off the slip.
    f.candidateId ? getCandidate(userId, f.candidateId) : undefined,
    f.formatId ? getFormat(userId, f.formatId) : undefined,
  ]);
  const slips = voters.map((voter, i) => ({
    voter,
    serial: slipSerial(design.serialMode, design.serialStart, offset + i, voter.serialNo),
  }));
  const ctx = { candidate: candidate ?? null, format: format ?? null, digits: design.digits, wardNo: null, areaName: null };
  const n = (v: number) => fmtNumber(v, design.digits);
  const label = exportLabel(f, design.digits);

  return (
    <>
      <div className="no-print flex flex-col gap-4">
        <div>
          <Link href="/export" className="text-primary underline">
            ← পিডিএফ তৈরি
          </Link>
          <h1 className="mt-2">{label}</h1>
          <p className="sub">
            {n(total)} জন ভোটার · {LAYOUT_SPEC[exp.layout].label} · {n(Math.ceil(total / perPage(exp.layout)))} পাতা
          </p>
        </div>
        {parts > 1 && (
          <nav aria-label="অংশ" className="flex flex-wrap items-center gap-2">
            <span className="sub">বড় তালিকা {n(parts)} অংশে ছাপা হবে:</span>
            {Array.from({ length: parts }, (_, i) => i + 1).map((p) => (
              <Link
                key={p}
                href={`/export/${exp.id}?part=${p}`}
                className={p === part ? "chip on" : "chip"}
                aria-current={p === part ? "page" : undefined}
              >
                অংশ {n(p)}
              </Link>
            ))}
          </nav>
        )}
        <div className="card flex flex-wrap items-center gap-4">
          <PrintButton />
          <p className="sub text-[13px]">
            প্রিন্ট উইন্ডোতে গন্তব্য &quot;Save as PDF&quot;, কাগজ A4, মার্জিন &quot;None&quot; ও &quot;Background graphics&quot; বন্ধ রাখুন।
          </p>
        </div>
      </div>

      {total === 0 ? (
        <p className="card">এই বাছাইয়ে এখন কোনো ভোটার নেই।</p>
      ) : (
        <div className="print-sheets">
          {paginate(slips, exp.layout).map((page, i) => (
            <SlipPage key={i} page={i} layout={exp.layout} slips={page} ctx={ctx} />
          ))}
        </div>
      )}
    </>
  );
}
