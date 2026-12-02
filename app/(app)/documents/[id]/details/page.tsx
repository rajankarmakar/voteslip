import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUserOrNotFound } from "@/lib/auth";
import { getListDetails } from "@/lib/data/lists";
import { getSlipJob } from "@/lib/data/slips";
import { getSettings } from "@/lib/data/settings";
import { GENDER_LABEL } from "@/lib/labels";
import { documentIdSchema } from "@/lib/validation/documents";
import { DetailsForm } from "./DetailsForm";
import { PosterPick } from "./PosterPick";
import { SlipPdf } from "./SlipPdf";

// One list's slip details, poster and QR address (slip design: artifact R2fjGHWRua6CfDbNkMydNQ).
export default async function ListDetailsPage({ params }: PageProps<"/documents/[id]/details">) {
  const userId = await requireUserOrNotFound();
  const id = documentIdSchema.safeParse((await params).id);
  if (!id.success) notFound();
  const [list, settings, slips] = await Promise.all([
    getListDetails(userId, id.data),
    getSettings(userId),
    getSlipJob(userId, id.data),
  ]);
  if (!list) notFound(); // unknown, not yours, or upload not complete: all look the same

  const { id: documentId, fileName, gender, qrCode, posterUrl, ...details } = list;
  return (
    <>
      <div>
        <h1>স্লিপের তথ্য</h1>
        <p className="sub">
          {fileName ?? "তালিকা"} · {GENDER_LABEL[gender]}
        </p>
      </div>
      <DetailsForm documentId={documentId} initial={details} digits={settings.digits} />
      <div className="card flex flex-col gap-3">
        <h2>পোস্টার</h2>
        <PosterPick documentId={documentId} posterUrl={posterUrl} />
        <p className="sub text-[13px]">
          QR কোডের ঠিকানা:{" "}
          <Link href={`/p/${qrCode}`} target="_blank" rel="noopener">
            /p/{qrCode}
          </Link>
        </p>
      </div>
      <div className="card flex flex-col gap-3">
        <h2>স্লিপ PDF</h2>
        <SlipPdf key={JSON.stringify(slips)} documentId={documentId} initial={slips} digits={settings.digits} />
      </div>
      <div>
        <Link className="btn o" href="/documents">
          ডকুমেন্টে ফিরুন
        </Link>
      </div>
    </>
  );
}
