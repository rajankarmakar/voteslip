import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUserOrNotFound } from "@/lib/auth";
import { getReviewSummary } from "@/lib/data/review";
import { getSettings } from "@/lib/data/settings";
import { GENDER_LABEL } from "@/lib/labels";
import { fmtDigits, fmtNumber } from "@/lib/text";
import { documentIdSchema } from "@/lib/validation/documents";
import { ReviewWorkspace } from "./ReviewWorkspace";

// Design: design/screens/03-review.html
export default async function ReviewPage({ params }: PageProps<"/documents/[id]/review">) {
  const userId = await requireUserOrNotFound();
  const id = documentIdSchema.safeParse((await params).id);
  if (!id.success) notFound();
  const [summary, settings] = await Promise.all([getReviewSummary(userId, id.data), getSettings(userId)]);
  if (!summary) notFound();

  const { doc, total } = summary;
  const n = (v: number) => fmtNumber(v, settings.digits);
  const expected = doc.expectedCount;
  const pct = expected ? Math.min(100, Math.round((total / expected) * 100)) : 100;

  return (
    <>
      <div>
        <h1>OCR যাচাই</h1>
        <p className="sub">ভুল থাকলে সরাসরি ঠিক করুন, তারপর নিশ্চিত করুন</p>
      </div>
      <div className="card">
        <div className="row" style={{ justifyContent: "space-between" }}>
          <b>
            {doc.wardNo != null ? `ওয়ার্ড ${fmtDigits(String(doc.wardNo).padStart(2, "0"), settings.digits)} · ` : ""}
            {doc.areaName ?? doc.fileName ?? "তালিকা"} · {GENDER_LABEL[doc.gender]}
          </b>
          <span className={expected && total < expected ? "tag w" : "tag"}>
            {expected ? `${n(expected)} এর মধ্যে ${n(total)} পাওয়া গেছে` : `${n(total)} জন ভোটার`}
          </span>
        </div>
        <div className="bar" style={{ marginTop: 10 }}>
          <i style={{ width: `${pct}%` }} />
        </div>
      </div>
      <ReviewWorkspace
        documentId={doc.id}
        status={doc.status}
        initialFlagged={summary.flagged}
        total={total}
        digits={settings.digits}
      />
      <div className="flex gap-2">
        <Link className="btn o" href={`/documents/${doc.id}/process`}>
          OCR আবার চালান
        </Link>
        <Link className="btn o" href="/documents">
          ডকুমেন্টে ফিরুন
        </Link>
      </div>
    </>
  );
}
