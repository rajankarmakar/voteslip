import Link from "next/link";
import { requireUserOrNotFound } from "@/lib/auth";
import { listDocuments, listWards } from "@/lib/data/documents";
import { getSettings } from "@/lib/data/settings";
import { DOC_STATUS_LABEL, GENDER_LABEL } from "@/lib/labels";
import { fmtDigits, fmtNumber } from "@/lib/text";
import { DOC_STATUSES, parseDocumentFilters } from "@/lib/validation/documents";
import { DeleteButton } from "./DeleteButton";

// Design: design/screens/09-documents.html
export default async function DocumentsPage({ searchParams }: PageProps<"/documents">) {
  const userId = await requireUserOrNotFound();
  const f = parseDocumentFilters(await searchParams);
  const [{ rows, hasMore }, wards, settings] = await Promise.all([
    listDocuments(userId, f),
    listWards(userId),
    getSettings(userId),
  ]);
  const n = (v: number) => fmtNumber(v, settings.digits);
  const ward = (w: number) => fmtDigits(String(w).padStart(2, "0"), settings.digits);

  const pageHref = (page: number) => {
    const p = new URLSearchParams();
    if (f.q) p.set("q", f.q);
    if (f.ward) p.set("ward", String(f.ward));
    if (f.gender) p.set("gender", f.gender);
    if (f.status) p.set("status", f.status);
    if (page > 1) p.set("page", String(page));
    const s = p.toString();
    return s ? `/documents?${s}` : "/documents";
  };

  return (
    <>
      <div>
        <h1>ডকুমেন্ট</h1>
        <p className="sub">আপলোড করা সব তালিকা খুঁজুন ও পরিচালনা করুন</p>
      </div>

      <form className="card" method="get" role="search">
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
        {rows.length === 0 ? (
          <div className="flex flex-col items-start gap-3">
            <p className="sub">{f.q || f.ward || f.gender || f.status ? "কোনো তালিকা মেলেনি।" : "এখনো কোনো তালিকা আপলোড করা হয়নি।"}</p>
            <Link className="btn" href="/documents/new">
              নতুন তালিকা আপলোড
            </Link>
          </div>
        ) : (
          <div className="tbl">
            <table>
              <thead>
                <tr>
                  <th>ফাইল</th>
                  <th>ওয়ার্ড</th>
                  <th>এলাকা</th>
                  <th>লিঙ্গ</th>
                  <th>পাতা</th>
                  <th>ভোটার</th>
                  <th>অবস্থা</th>
                  <th>
                    <span className="sr-only">কাজ</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((d) => {
                  const st = DOC_STATUS_LABEL[d.status];
                  const label = d.fileName || d.areaName || "তালিকা";
                  // Uploaded lists go to OCR; processed lists go to review. Incomplete uploads can only be deleted.
                  const view =
                    d.status === "pending"
                      ? null
                      : d.status === "uploaded" || d.status === "processing"
                        ? `/documents/${d.id}/process`
                        : `/documents/${d.id}/review`;
                  return (
                    <tr key={d.id}>
                      <td className="max-w-64 truncate" title={d.fileName ?? undefined}>
                        {d.fileName || "—"}
                      </td>
                      <td>{d.wardNo == null ? "—" : ward(d.wardNo)}</td>
                      <td>{d.areaName || "—"}</td>
                      <td>{GENDER_LABEL[d.gender]}</td>
                      <td>{d.pageCount == null ? "—" : n(d.pageCount)}</td>
                      <td>{n(d.voterCount)}</td>
                      <td>
                        <span className={st.warn ? "tag w" : "tag"}>{st.text}</span>
                      </td>
                      <td className="whitespace-nowrap">
                        <span className="inline-flex gap-2">
                          {view && (
                            <Link className="btn o" href={view}>
                              দেখুন
                            </Link>
                          )}
                          <DeleteButton id={d.id} label={label} />
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {(f.page > 1 || hasMore) && (
          <nav className="mt-3 flex gap-2" aria-label="পাতা">
            {f.page > 1 && (
              <Link className="btn o" href={pageHref(f.page - 1)}>
                আগের পাতা
              </Link>
            )}
            {hasMore && (
              <Link className="btn o" href={pageHref(f.page + 1)}>
                পরের পাতা
              </Link>
            )}
          </nav>
        )}
      </div>
    </>
  );
}
