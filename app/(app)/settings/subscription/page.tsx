import { currentUser } from "@clerk/nextjs/server";
import Link from "next/link";
import { Pill, day } from "@/app/admin/ui";
import { Timeline } from "@/components/Timeline";
import { requireUserOrNotFound } from "@/lib/auth";
import { daysLeft } from "@/lib/billing/plan";
import { planState } from "@/lib/billing/plan-state";
import { upcoming } from "@/lib/billing/timeline";
import { getAppSettings } from "@/lib/data/admin-settings";
import { getMyPlan } from "@/lib/data/timeline";
import { getUi } from "@/lib/i18n/server";
import { PlanCard, longDay } from "../../plan/PlanCard";
import { SettingsTabs } from "../SettingsTabs";

// Settings › সাবস্ক্রিপশন (approved design: artifact AxYt5JpWNPhzvoFm31Whgo, board UserAccount):
// a notice when something needs doing, the plan with its dates, and the account timeline.
export default async function SubscriptionPage() {
  const userId = await requireUserOrNotFound();
  const [{ t, digits }, me, app, user] = await Promise.all([getUi(userId), getMyPlan(userId), getAppSettings(userId), currentUser()]);
  const e = me.entitlement;
  const state = planState(e);
  const notice = state !== "paid" && state !== "free";
  const run = me.run;
  const progress = run
    ? Math.min(100, Math.max(0, Math.round(((me.now.getTime() - run.startsAt.getTime()) / (run.endsAt.getTime() - run.startsAt.getTime())) * 100)))
    : 0;
  const warn = state === "endsSoon";
  // while suspended the paid days still run: show them, but the badge says suspended
  const left = run ? (e.kind === "paid" ? e.daysLeft : daysLeft(run.endsAt, me.now)) : null;
  const fact = (label: string, value: React.ReactNode, tone = "") => (
    <div>
      <dt className="sub text-[13px]">{label}</dt>
      <dd className={`m-0 font-semibold ${tone}`}>{value}</dd>
    </div>
  );

  return (
    <div className="flex max-w-[1100px] flex-col gap-5">
      <div>
        <p className="sub text-[13px]">{t.settings.title}</p>
        <h1>{t.account.title}</h1>
      </div>
      <SettingsTabs active="subscription" t={t} />
      {notice && <PlanCard e={e} t={t} digits={digits} contactPhone={app.contactPhone} freeLimit={me.freeLimit} />}

      <div className="flex flex-wrap items-start gap-5">
        <section className="card flex min-w-0 flex-[1_1_320px] flex-col gap-3.5">
          <div className="flex items-center gap-2.5">
            <h2 className="m-0 text-[19px]">{t.account.yourPlan}</h2>
            {e.kind === "suspended" ? (
              <Pill kind="bad">{t.admin.suspended}</Pill>
            ) : run ? (
              <Pill kind="ok">{t.account.active(t.admin.planName[run.plan])}</Pill>
            ) : (
              <Pill kind="plain">{t.account.free}</Pill>
            )}
          </div>
          <dl className="m-0 grid grid-cols-2 gap-3">
            {run ? (
              <>
                {fact(t.account.start, day(run.startsAt, digits))}
                {fact(t.account.end, day(run.endsAt, digits))}
                {left !== null && fact(t.account.left, t.account.days(left), warn ? "text-[#8a4107]" : "")}
                {fact(t.account.pdfsMonth, t.account.unlimited(me.pdfsThisMonth))}
              </>
            ) : (
              <>
                {fact(t.account.pdfsMonth, e.kind === "free" ? t.account.used(e.used, e.limit) : t.account.unlimited(me.pdfsThisMonth))}
                {e.kind === "free" && fact(t.account.resets, longDay(e.resetsAt, digits))}
              </>
            )}
          </dl>
          {run && (
            <div
              role="progressbar"
              aria-label={t.account.progress}
              aria-valuenow={progress}
              aria-valuemin={0}
              aria-valuemax={100}
              className="h-2.5 overflow-hidden rounded-[5px] bg-[var(--color-primary-tint)]"
            >
              <div className={`h-2.5 ${warn ? "bg-[#c26a12]" : "bg-[var(--color-primary)]"}`} style={{ width: `${progress}%` }} />
            </div>
          )}
          <Link href="/upgrade" className="btn o self-start no-underline">
            {t.account.pricesLink}
          </Link>
        </section>

        <section className="card flex min-w-0 flex-[2_1_480px] flex-col gap-3.5">
          <div className="flex flex-col gap-0.5">
            <h2 className="m-0 text-[19px]">{t.account.timeline}</h2>
            <span className="sub text-[14px]">{t.account.timelineSub}</span>
          </div>
          <Timeline
            events={me.events}
            upcoming={e.kind === "paid" ? upcoming(run, me.events, me.now) : []}
            joinedAt={user?.createdAt ? new Date(user.createdAt) : null}
            freeLimit={me.freeLimit}
            t={t}
            digits={digits}
          />
        </section>
      </div>
    </div>
  );
}
