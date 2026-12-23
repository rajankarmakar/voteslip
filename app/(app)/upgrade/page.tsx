import Link from "next/link";
import { requireUserOrNotFound } from "@/lib/auth";
import { getAppSettings } from "@/lib/data/admin-settings";
import { getEntitlement } from "@/lib/data/plan";
import { getProfile } from "@/lib/data/settings";
import { getUi } from "@/lib/i18n/server";
import { fmtDigits } from "@/lib/text";
import { FreeBar, longDay } from "../plan/PlanCard";
import { CopyButton } from "./CopyButton";

// "আপগ্রেড": the plans and their prices, and how to pay by bKash. Payment is checked by hand:
// the super admin activates the plan from the admin pages, so nothing here takes money.
export default async function UpgradePage() {
  const userId = await requireUserOrNotFound();
  const [{ t, digits }, e, app, profile] = await Promise.all([getUi(userId), getEntitlement(userId), getAppSettings(userId), getProfile(userId)]);
  const plans = [
    { plan: "6m" as const, months: 6, price: app.price6mBdt },
    { plan: "12m" as const, months: 12, price: app.price12mBdt },
  ];
  const ready = !!app.bkashNumber;
  return (
    <div className="flex max-w-[820px] flex-col gap-5">
      <div>
        <p className="sub text-[13px]">{t.upgrade.crumb}</p>
        <h1>{t.upgrade.title}</h1>
        {e.kind === "free" && (
          <div className="mt-2 flex max-w-[420px] flex-col gap-2">
            <p className="sub">{t.upgrade.nowFree(e.used, e.limit)}</p>
            <FreeBar used={e.used} limit={e.limit} label={t.plan.freeBar} />
          </div>
        )}
        {e.kind === "paid" && <p className="sub mt-1">{t.upgrade.nowPaid(t.admin.planName[e.plan], longDay(e.endsAt, digits))}</p>}
      </div>

      <section aria-labelledby="plans" className="flex flex-col gap-3">
        <h2 id="plans" className="text-[17px] font-semibold">
          {t.upgrade.plans}
        </h2>
        <div className="row">
          {plans.map((p) => (
            <div key={p.plan} className={`card col flex flex-col gap-2 ${p.plan === "12m" ? "border-[var(--color-primary)]" : ""}`}>
              <div className="flex items-center justify-between gap-2">
                <strong className="text-[18px]">{t.admin.planName[p.plan]}</strong>
                {p.plan === "12m" && <span className="rounded-full bg-[#e7f3ec] px-2.5 py-0.5 text-[12px] font-semibold text-primary">{t.upgrade.longer}</span>}
              </div>
              <div className="text-[26px] font-bold">{p.price != null ? t.admin.money(p.price) : <span className="sub text-[16px] font-medium">{t.upgrade.priceSoon}</span>}</div>
              <p className="sub text-[14px]">{t.upgrade.months(p.months)}</p>
              <ul className="mt-1 flex flex-col gap-1 text-[14px]">
                {t.upgrade.features.map((f) => (
                  <li key={f}>✓ {f}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="pay" className="card flex flex-col gap-3">
        <h2 id="pay" className="text-[17px] font-semibold">
          {t.upgrade.howToPay}
        </h2>
        {ready ? (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <span className="sub text-[14px]">{t.upgrade.bkashNumber}</span>
              <strong className="text-[20px] tracking-wide">{fmtDigits(app.bkashNumber!, digits)}</strong>
              <CopyButton value={app.bkashNumber!} label={t.upgrade.copy} done={t.upgrade.copied} />
            </div>
            <ol className="flex list-decimal flex-col gap-1.5 pl-5 text-[15px]">
              <li>{t.upgrade.step1}</li>
              <li>
                {t.upgrade.step2}{" "}
                {profile.phone ? (
                  <strong>{fmtDigits(profile.phone, digits)}</strong>
                ) : (
                  <Link href="/settings" className="text-primary underline">
                    {t.upgrade.addPhone}
                  </Link>
                )}
              </li>
              <li>{t.upgrade.step3}</li>
            </ol>
            {app.paymentNote && <p className="whitespace-pre-line text-[14px]">{app.paymentNote}</p>}
          </>
        ) : (
          <p className="sub">{t.upgrade.notReady}</p>
        )}
        {app.contactPhone && <p className="sub text-[14px]">{t.upgrade.cashBank(fmtDigits(app.contactPhone, digits))}</p>}
      </section>

      <Link href="/" className="sub self-start text-[14px] underline">
        {t.upgrade.back}
      </Link>
    </div>
  );
}
