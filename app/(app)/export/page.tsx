import Link from "next/link";
import { Pagination } from "@/components/Pagination";
import { requireUserOrNotFound } from "@/lib/auth";
import { getCandidate } from "@/lib/data/candidates";
import { getSlipDesign } from "@/lib/data/designs";
import { countExportVoters, exportOptions, listExports } from "@/lib/data/export";
import { getFormat } from "@/lib/data/formats";
import { exportLabel } from "@/lib/slips/label";
import { parsePaging } from "@/lib/pagination";
import { perPage } from "@/lib/slips/layout";
import { fmtDhakaDate } from "@/lib/slips/serial";
import { fmtNumber } from "@/lib/text";
import { parseExportFilters } from "@/lib/validation/export";
import { ExportFilters } from "./ExportFilters";

// Design: design/screens/06-export.html
export default async function ExportPage({ searchParams }: PageProps<"/export">) {
  const userId = await requireUserOrNotFound();
  const design = await getSlipDesign(userId);
  const sp = await searchParams;
  const f = parseExportFilters(sp, design.layout);
  const paging = parsePaging(sp);
  const [options, total, history, candidate, format] = await Promise.all([
    exportOptions(userId),
    countExportVoters(userId, f),
    listExports(userId, paging),
    design.candidateId ? getCandidate(userId, design.candidateId) : undefined,
    design.formatId ? getFormat(userId, design.formatId) : undefined,
  ]);
  const n = (v: number) => fmtNumber(v, design.digits);
  const pages = Math.ceil(total / perPage(f.layout));

  return (
    <>
      <div>
        <h1>পিডিএফ তৈরি</h1>
        <p className="sub">কাদের স্লিপ ছাপবেন বেছে নিন</p>
      </div>

      {options.length === 0 ? (
        <div className="card flex flex-col items-start gap-3">
          <p>এখনো কোনো প্রসেস করা ভোটার তালিকা নেই।</p>
          <Link className="btn" href="/documents/new">
            তালিকা আপলোড করুন
          </Link>
        </div>
      ) : (
        <>
          <p className="sub">
            ডিজাইন: প্রার্থী <b className="text-ink">{candidate?.name ?? "নেই"}</b> · ফরম্যাট{" "}
            <b className="text-ink">{format?.name ?? "নেই"}</b> ·{" "}
            <Link href="/designs" className="text-primary underline">
              বদলান
            </Link>
          </p>
          <ExportFilters
            filters={f}
            options={options}
            digits={design.digits}
            summary={`মোট ${n(total)} জন ভোটার · ${n(pages)} পাতা`}
            canExport={total > 0}
          />
        </>
      )}

      {history.total > 0 && (
        <div className="card">
          <h2>আগের ফাইল</h2>
          <div className="tbl">
            <table>
              <thead>
                <tr>
                  <th>ফাইল</th>
                  <th>তারিখ</th>
                  <th>ভোটার</th>
                  <th>পাতা</th>
                  <th>
                    <span className="sr-only">খুলুন</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {history.rows.map((e) => (
                  <tr key={e.id}>
                    <td>{exportLabel(e.filters, design.digits)}</td>
                    <td>{fmtDhakaDate(e.createdAt, design.digits)}</td>
                    <td>{n(e.voterCount)}</td>
                    <td>{n(Math.ceil(e.voterCount / perPage(e.layout)))}</td>
                    <td>
                      <Link className="btn o" href={`/export/${e.id}`}>
                        আবার খুলুন
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination total={history.total} page={history.page} size={paging.size} digits={design.digits} label="টি ফাইল" />
        </div>
      )}
    </>
  );
}
