import Link from "next/link";
import { requireUserOrNotFound } from "@/lib/auth";
import { getSettings } from "@/lib/data/settings";
import { CurrentGeneration } from "./home/CurrentGeneration";
import { NewSlip } from "./home/NewSlip";

// Dashboard (approved design: artifact 3Dcy6v6yeqGXJzkKeNAMaJ, board Main): the PDFs made from
// this tab, then the new-slip form, unchanged. Every earlier PDF is on /generated.
export default async function Home() {
  const userId = await requireUserOrNotFound();
  const { slipLine1, slipLine2, slipFooter, perPage, digits, ocrLang } = await getSettings(userId);
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="sub text-[13px] font-medium">ড্যাশবোর্ড</div>
          <h1>স্লিপ তৈরি করুন</h1>
        </div>
        <Link href="/generated" className="text-[14px] font-semibold">
          আগের সব তৈরি পিডিএফ →
        </Link>
      </div>
      <CurrentGeneration digits={digits} />
      <NewSlip defaults={{ slipLine1, slipLine2, slipFooter, perPage }} digits={digits} ocrLang={ocrLang} />
    </>
  );
}
