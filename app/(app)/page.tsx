import { requireUserOrNotFound } from "@/lib/auth";
import { listHomeRows } from "@/lib/data/lists";
import { getSettings } from "@/lib/data/settings";
import { getSlipJobs } from "@/lib/data/slips";
import { parsePaging } from "@/lib/pagination";
import { CurrentGeneration } from "./home/CurrentGeneration";
import { NewSlip } from "./home/NewSlip";
import { SavedLists } from "./home/SavedLists";

// Dashboard (approved design: artifact 3Dcy6v6yeqGXJzkKeNAMaJ, board Main): the PDFs made from
// this tab, then the new-slip form, unchanged. The saved lists below move to their own page next.
export default async function Home({ searchParams }: PageProps<"/">) {
  const userId = await requireUserOrNotFound();
  const paging = parsePaging(await searchParams);
  const [settings, lists] = await Promise.all([getSettings(userId), listHomeRows(userId, paging)]);
  const jobs = await getSlipJobs(userId, lists.rows.map((r) => r.id));
  const { slipLine1, slipLine2, slipFooter, perPage, digits, ocrLang } = settings;
  return (
    <>
      <div>
        <div className="sub text-[13px] font-medium">ড্যাশবোর্ড</div>
        <h1>স্লিপ তৈরি করুন</h1>
      </div>
      <CurrentGeneration digits={digits} />
      <NewSlip defaults={{ slipLine1, slipLine2, slipFooter, perPage }} digits={digits} ocrLang={ocrLang} />
      <SavedLists
        rows={lists.rows}
        jobs={jobs}
        total={lists.total}
        page={lists.page}
        size={paging.size}
        digits={digits}
        ocrLang={ocrLang}
      />
    </>
  );
}
