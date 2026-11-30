import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUserOrNotFound } from "@/lib/auth";
import { getProcessContext } from "@/lib/data/ocr";
import { getSettings } from "@/lib/data/settings";
import { GENDER_LABEL } from "@/lib/labels";
import { documentIdSchema } from "@/lib/validation/documents";
import { Processor } from "./Processor";

// Design: design/screens/08-process.html
export default async function ProcessPage({ params }: PageProps<"/documents/[id]/process">) {
  const userId = await requireUserOrNotFound();
  const id = documentIdSchema.safeParse((await params).id);
  if (!id.success) notFound();
  const [ctx, settings] = await Promise.all([getProcessContext(userId, id.data), getSettings(userId)]);
  if (!ctx) notFound(); // unknown, not yours, or upload not complete: all look the same

  const d = ctx.doc;
  return (
    <>
      <div>
        <h1>স্বয়ংক্রিয় ক্রপ ও OCR</h1>
        <p className="sub">
          {d.fileName ?? "তালিকা"} · {d.areaName ?? "—"} · {GENDER_LABEL[d.gender]}
        </p>
      </div>
      <Processor
        documentId={d.id}
        status={d.status}
        savedPages={ctx.savedPages}
        savedVoters={ctx.savedVoters}
        lastSerial={ctx.lastSerial}
        ocrLang={settings.ocrLang}
        digits={settings.digits}
      />
      <div>
        <Link className="btn o" href="/documents">
          ডকুমেন্টে ফিরুন
        </Link>
      </div>
    </>
  );
}
