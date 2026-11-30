import Link from "next/link";
import { Pagination } from "@/components/Pagination";
import { requireUserOrNotFound } from "@/lib/auth";
import { listDocuments, listWards } from "@/lib/data/documents";
import { getSettings } from "@/lib/data/settings";
import { DOC_STATUS_LABEL } from "@/lib/labels";
import { fmtDigits } from "@/lib/text";
import { DOC_STATUSES, parseDocumentFilters } from "@/lib/validation/documents";
import { parsePaging } from "@/lib/pagination";
import { DocumentsTable } from "./DocumentsTable";

// Design: design/screens/09-documents.html
export default async function DocumentsPage({ searchParams }: PageProps<"/documents">) {
  const userId = await requireUserOrNotFound();
  const sp = await searchParams;
  const f = parseDocumentFilters(sp);
  const { size } = parsePaging(sp);
  const [{ rows, total, page }, wards, settings] = await Promise.all([
    listDocuments(userId, f, size),
    listWards(userId),
    getSettings(userId),
  ]);
  const ward = (w: number) => fmtDigits(String(w).padStart(2, "0"), settings.digits);

  return (
    <>
      <div>
        <h1>ডকুমেন্ট</h1>
        <p className="sub">আপলোড করা সব তালিকা খুঁজুন ও পরিচালনা করুন</p>
      </div>

      <form className="card" method="get" role="search">
        {/* A new search starts at page 1 but keeps the chosen page size. */}
        <input type="hidden" name="size" value={size} />
        <div className="row items-end">
          <div className="col">
            <label className="lbl">
              খুঁজুন
              <input className="in" type="search" name="q" defaultValue={f.q} placeholder="ফাইল, এলাকা বা নম্বর" maxLength={80} />
            </label>
          </div>
          <div className="col">
            <label className="lbl">
              ওয়ার্ড
              <select className="in" name="ward" defaultValue={f.ward ?? ""}>
                <option value="">সব</option>
                {wards.map((w) => (
                  <option key={w} value={w}>
                    {ward(w)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="col">
            <label className="lbl">
              লিঙ্গ
              <select className="in" name="gender" defaultValue={f.gender ?? ""}>
                <option value="">সব</option>
                <option value="male">পুরুষ</option>
                <option value="female">মহিলা</option>
              </select>
            </label>
          </div>
          <div className="col">
            <label className="lbl">
              অবস্থা
              <select className="in" name="status" defaultValue={f.status ?? ""}>
                <option value="">সব</option>
                {DOC_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {DOC_STATUS_LABEL[s].text}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="flex gap-2" style={{ flex: "none" }}>
            <button className="btn" type="submit">
              খুঁজুন
            </button>
            <Link className="btn o" href="/documents">
              মুছে ফেলুন
            </Link>
          </div>
        </div>
      </form>

      <div className="card">
        <Pagination total={total} page={page} size={size} digits={settings.digits} label="টি তালিকা" />
        {rows.length === 0 ? (
          <div className="flex flex-col items-start gap-3">
            <p className="sub">{f.q || f.ward || f.gender || f.status ? "কোনো তালিকা মেলেনি।" : "এখনো কোনো তালিকা আপলোড করা হয়নি।"}</p>
            <Link className="btn" href="/documents/new">
              নতুন তালিকা আপলোড
            </Link>
          </div>
        ) : (
          // Remount on new rows (page, filters, after a delete) so a selection never carries over.
          <DocumentsTable key={rows.map((r) => r.id).join(",")} rows={rows} digits={settings.digits} />
        )}
      </div>
    </>
  );
}
