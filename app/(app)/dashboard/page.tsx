import Link from "next/link";
import { Pagination } from "@/components/Pagination";
import { requireUserOrNotFound } from "@/lib/auth";
import { getDashboard } from "@/lib/data/dashboard";
import { getSettings } from "@/lib/data/settings";
import { DOC_STATUS_LABEL, GENDER_LABEL } from "@/lib/labels";
import { documentHref } from "@/lib/links";
import { parsePaging } from "@/lib/pagination";
import { fmtNumber } from "@/lib/text";

// Design: design/screens/01-dashboard.html
export default async function DashboardPage({ searchParams }: PageProps<"/dashboard">) {
  const userId = await requireUserOrNotFound();
  const paging = parsePaging(await searchParams, 10);
  const [data, settings] = await Promise.all([getDashboard(userId, paging), getSettings(userId)]);
  const n = (v: number) => fmtNumber(v, settings.digits);

  const stats = [
    { label: "মোট তালিকা", value: data.documents },
    { label: "মোট ভোটার", value: data.voters },
    { label: "যাচাই বাকি", value: data.needsReview },
    { label: "তৈরি স্লিপ", value: data.slipsPrinted },
  ];

  return (
    <>
      <div>
        <h1>ড্যাশবোর্ড</h1>
        <p className="sub">আপনার সব ভোটার তালিকা ও স্লিপের সারসংক্ষেপ</p>
      </div>

      <div className="row">
        {stats.map((s) => (
          <div key={s.label} className="card col" style={{ minWidth: 160 }}>
            <div className="sub">{s.label}</div>
            <div className="big">{n(s.value)}</div>
          </div>
        ))}
      </div>

      <div className="card">
        <h2>সাম্প্রতিক আপলোড</h2>
        <Pagination total={data.documents} page={data.recentPage} size={paging.size} digits={settings.digits} label="টি তালিকা" />
        {data.recent.length === 0 ? (
          <p className="sub">এখনো কোনো তালিকা আপলোড করা হয়নি।</p>
        ) : (
          <div className="tbl">
            <table>
              <thead>
                <tr>
                  <th>ওয়ার্ড</th>
                  <th>এলাকা</th>
                  <th>লিঙ্গ</th>
                  <th>ভোটার</th>
                  <th>অবস্থা</th>
                </tr>
              </thead>
              <tbody>
                {data.recent.map((d) => {
                  const st = DOC_STATUS_LABEL[d.status];
                  return (
                    <tr key={d.id}>
                      <td>{d.wardNo == null ? "—" : n(d.wardNo)}</td>
                      <td>
                        {documentHref(d.id, d.status) ? (
                          <Link href={documentHref(d.id, d.status)!} className="text-primary underline-offset-2 hover:underline">
                            {d.areaName || "—"}
                          </Link>
                        ) : (
                          d.areaName || "—"
                        )}
                      </td>
                      <td>{GENDER_LABEL[d.gender]}</td>
                      <td>{n(d.voterCount)}</td>
                      <td>
                        <span className={st.warn ? "tag w" : "tag"}>{st.text}</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div>
        <Link href="/documents/new" className="btn">
          নতুন তালিকা আপলোড
        </Link>
      </div>
    </>
  );
}
