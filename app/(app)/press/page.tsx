import Link from "next/link";
import { Pagination } from "@/components/Pagination";
import { PressTable } from "@/components/PressTable";
import { requireUserOrNotFound } from "@/lib/auth";
import { getSlipDesign } from "@/lib/data/designs";
import { listWards } from "@/lib/data/documents";
import { pressSummary } from "@/lib/data/press";
import { getSettings } from "@/lib/data/settings";
import { clampPage, offsetOf, parsePaging } from "@/lib/pagination";
import { parsePressFilters } from "@/lib/validation/press";
import { PressFilters } from "./PressFilters";

// Design: design/screens/11-press.html
// Spec §17 Q8 (what the old app's press report contained) is still open; this follows the design.
export default async function PressPage({ searchParams }: PageProps<"/press">) {
  const userId = await requireUserOrNotFound();
  const [design, settings, wards] = await Promise.all([getSlipDesign(userId), getSettings(userId), listWards(userId)]);
  const sp = await searchParams;
  const f = parsePressFilters(sp, { layout: design.layout, paper: settings.paper });
  const summary = await pressSummary(userId, f);
  // At most 99 wards: page on screen; the totals row (and the print sheet) still cover every ward.
  const paging = clampPage(parsePaging(sp), summary.rows.length);
  const pageRows = summary.rows.slice(offsetOf(paging), offsetOf(paging) + paging.size);

  return (
    <>
      <div>
        <h1>প্রেস রিপোর্ট</h1>
        <p className="sub">প্রেসে পাঠানোর জন্য সারসংক্ষেপ ও ফাইল</p>
      </div>

      <PressFilters filters={f} wards={wards} digits={design.digits} canExport={summary.totals.total > 0} />

      <div className="card">
        <h2>সারসংক্ষেপ</h2>
        {summary.rows.length === 0 ? (
          <p className="sub">
            এখনো কোনো প্রসেস করা ভোটার নেই।{" "}
            <Link href="/documents/new" className="text-primary underline">
              তালিকা আপলোড করুন
            </Link>
          </p>
        ) : (
          <div className="tbl">
            <PressTable summary={summary} rows={pageRows} digits={design.digits} paper={f.paper} />
          </div>
        )}
        <Pagination total={summary.rows.length} page={paging.page} size={paging.size} digits={design.digits} label="টি ওয়ার্ড" />
        <p className="sub mt-3 text-[13px]">যাচাই বাকি থাকা ভোটার গণনায় নেই (পিডিএফ তৈরির ডিফল্টের মতো)।</p>
      </div>
    </>
  );
}
