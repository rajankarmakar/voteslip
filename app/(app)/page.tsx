import Link from "next/link";
import { z } from "zod";
import { requireUserOrNotFound } from "@/lib/auth";
import { canMakePdfs, planState } from "@/lib/billing/plan-state";
import { getAppSettings } from "@/lib/data/admin-settings";
import { getGalleryFile } from "@/lib/data/files";
import { getEntitlement } from "@/lib/data/plan";
import { getSettings } from "@/lib/data/settings";
import { getUi } from "@/lib/i18n/server";
import { CurrentGeneration } from "./home/CurrentGeneration";
import { NewSlip } from "./home/NewSlip";
import { PlanCard, longDay } from "./plan/PlanCard";

// Dashboard (approved design: artifact 3Dcy6v6yeqGXJzkKeNAMaJ, board Main): the PDFs made from
// this tab, then the new-slip form. Every earlier PDF is on /generated. "স্লিপে ব্যবহার" on the
// media page lands here with ?pdf=<file id> or ?poster=<file id>: the form starts with that file.
const fileId = (v: string | string[] | undefined) => z.uuid().safeParse(Array.isArray(v) ? v[0] : v).data ?? null;

export default async function Home({ searchParams }: PageProps<"/">) {
  const userId = await requireUserOrNotFound();
  const params = await searchParams;
  const pdfId = fileId(params.pdf);
  const posterId = fileId(params.poster);
  const [{ slipLine1, slipLine2, slipFooter, perPage, textStyle, ocrLang }, { digits, t }, pdf, poster, plan, app] = await Promise.all([
    getSettings(userId),
    getUi(userId),
    pdfId ? getGalleryFile(userId, "pdf", pdfId) : null,
    posterId ? getGalleryFile(userId, "image", posterId) : null,
    getEntitlement(userId),
    getAppSettings(userId),
  ]);
  // the new-slip form's red box when no new PDF can be made (the server checks again)
  const state = planState(plan);
  const blocked = canMakePdfs(state)
    ? null
    : plan.kind === "suspended"
      ? { title: t.plan.suspendedTitle, text: [t.plan.suspendedLine, plan.reason ? t.plan.because(plan.reason) : null].filter(Boolean).join(" "), upgrade: null }
      : plan.kind === "free" && state === "expiredOut"
        ? { title: t.plan.expiredOutTitle, text: t.plan.expiredOutLine(longDay(plan.resetsAt, digits), plan.limit), upgrade: t.plan.renew }
        : plan.kind === "free"
          ? { title: t.plan.freeOutTitle(plan.limit), text: t.plan.freeOutLine(longDay(plan.resetsAt, digits)), upgrade: t.plan.upgrade }
          : null;
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="sub text-[13px] font-medium">{t.home.eyebrow}</div>
          <h1>{t.home.title}</h1>
        </div>
        <Link href="/generated" className="text-[14px] font-semibold">
          {t.home.allPdfs}
        </Link>
      </div>
      <PlanCard e={plan} t={t} digits={digits} contactPhone={app.contactPhone} freeLimit={app.freePdfsPerMonth} />
      <CurrentGeneration digits={digits} />
      <NewSlip defaults={{ slipLine1, slipLine2, slipFooter, perPage, textStyle }} digits={digits} ocrLang={ocrLang} preset={{ pdf, poster }} blocked={blocked} />
    </>
  );
}
