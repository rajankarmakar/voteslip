import Link from "next/link";
import type { Entitlement } from "@/lib/billing/plan";
import { planState } from "@/lib/billing/plan-state";
import type { Dict } from "@/lib/i18n";
import { fmtDigits } from "@/lib/text";

// The user's plan (approved design: artifact AxYt5JpWNPhzvoFm31Whgo, boards UserDashboard and
// PlanStates): one card on the dashboard, a small one in the sidebar. Same words everywhere.

export const longDay = (d: Date, digits: "bn" | "en") =>
  new Intl.DateTimeFormat(digits === "bn" ? "bn-BD" : "en-GB", { day: "numeric", month: "long", timeZone: "Asia/Dhaka" }).format(d);
const fullDay = (d: Date, digits: "bn" | "en") =>
  new Intl.DateTimeFormat(digits === "bn" ? "bn-BD" : "en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Dhaka" }).format(d);

const TONE = {
  plain: "border-[var(--color-border)] bg-white",
  warn: "border-[#f3d6a8] bg-[var(--color-warning-bg)]",
  bad: "border-[#f0c9c4] bg-[#fdecea]",
};
const TITLE = { plain: "text-[var(--color-ink)]", ok: "text-[#0b5a41]", warn: "text-[#8a4107]", bad: "text-[#a1251b]" };

/** One segment per free PDF, used ones red. */
export function FreeBar({ used, limit, label }: { used: number; limit: number; label: string }) {
  if (limit <= 0) return null;
  return (
    <div role="progressbar" aria-label={label} aria-valuenow={Math.min(used, limit)} aria-valuemin={0} aria-valuemax={limit} className="grid max-w-[420px] gap-1" style={{ gridTemplateColumns: `repeat(${limit}, minmax(0, 1fr))` }}>
      {Array.from({ length: limit }, (_, i) => (
        <span key={i} className={`h-2.5 rounded-[5px] ${i < used ? "bg-[#a1251b]" : "bg-[var(--color-primary-tint)]"}`} />
      ))}
    </div>
  );
}

function Action({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} className="btn no-underline" style={{ minHeight: 48, fontSize: 16 }}>
      {label}
    </Link>
  );
}

export function PlanCard({
  e,
  t,
  digits,
  contactPhone,
  freeLimit,
}: {
  e: Entitlement;
  t: Dict;
  digits: "bn" | "en";
  contactPhone: string | null;
  /** the free plan's monthly PDFs (where a paid plan falls back to) */
  freeLimit: number;
}) {
  const s = planState(e);
  let tone: keyof typeof TONE = "plain";
  let titleTone: keyof typeof TITLE = "plain";
  let title: React.ReactNode;
  let body: React.ReactNode;
  let action: React.ReactNode = null;

  if (e.kind === "suspended") {
    tone = "bad";
    titleTone = "bad";
    title = t.plan.suspendedTitle;
    body = (
      <span className="text-[15px]">
        {[t.plan.suspendedLine, e.reason ? t.plan.because(e.reason) : null, contactPhone ? t.plan.contact(fmtDigits(contactPhone, digits)) : null].filter(Boolean).join(" ")}
      </span>
    );
  } else if (e.kind === "paid") {
    const name = t.adminUser.planOf[e.plan];
    if (s === "endsSoon") {
      tone = "warn";
      titleTone = "warn";
      title = t.plan.endsSoonTitle(e.daysLeft, longDay(e.endsAt, digits));
      body = <span className="text-[15px]">{t.plan.endsSoonLine(freeLimit)}</span>;
      action = <Action href="/upgrade" label={t.plan.renew} />;
    } else {
      titleTone = "ok";
      title = t.plan.paidTitle(name);
      body = <span className="text-[15px]">{t.plan.paidLine(fullDay(e.endsAt, digits), e.daysLeft)}</span>;
    }
  } else {
    const resets = longDay(e.resetsAt, digits);
    if (s === "expiredOut") {
      tone = "bad";
      titleTone = "bad";
      title = t.plan.expiredOutTitle;
      body = <span className="text-[15px]">{t.plan.expiredOutLine(resets, e.limit)}</span>;
      action = <Action href="/upgrade" label={t.plan.renew} />;
    } else if (s === "expired") {
      tone = "warn";
      titleTone = "warn";
      title = t.plan.expiredTitle;
      body = <span className="text-[15px]">{t.plan.expiredLine(e.left, e.limit)}</span>;
      action = <Action href="/upgrade" label={t.plan.renew} />;
    } else {
      title = (
        <span className="flex items-center gap-2.5">
          {t.plan.yourPlan}
          <span className="tag !bg-[#eceee9] !text-[#3d4a43]">{t.plan.free}</span>
        </span>
      );
      body = (
        <>
          <span className="text-[16px]">{t.plan.freeUsed(e.used, e.limit)}</span>
          <FreeBar used={e.used} limit={e.limit} label={t.plan.freeBar} />
          <span className="sub text-[14px]">{s === "freeOut" ? t.plan.freeOutLine(resets) : t.plan.freeResets(resets, e.limit)}</span>
        </>
      );
      action = (
        <span className="flex flex-col items-start gap-1.5">
          <Action href="/upgrade" label={t.plan.upgrade} />
          <span className="sub text-[13px]">{t.plan.upgradeSub}</span>
        </span>
      );
    }
  }

  return (
    <section aria-label={t.plan.yourPlan} className={`flex flex-wrap items-center justify-between gap-5 rounded-xl border px-6 py-5 ${TONE[tone]}`}>
      <div className="flex min-w-0 flex-[1_1_380px] flex-col gap-2">
        <h2 className={`m-0 text-[19px] ${TITLE[titleTone]}`}>{title}</h2>
        {body}
      </div>
      {action}
    </section>
  );
}

/** The sidebar's small card: how much is left, and where to upgrade. */
export function SidebarPlan({ e, t }: { e: Entitlement; t: Dict }) {
  const s = planState(e);
  const box = "flex flex-col gap-1.5 rounded-[10px] border p-3.5 no-underline text-[var(--color-ink)]";
  if (e.kind === "suspended")
    return (
      <Link href="/upgrade" className={`${box} border-[#f0c9c4] bg-[#fdecea]`}>
        <span className="text-[14px] font-semibold text-[#a1251b]">{t.plan.sideSuspended}</span>
      </Link>
    );
  if (e.kind === "paid")
    return (
      <Link href="/upgrade" className={`${box} ${s === "endsSoon" ? "border-[#f3d6a8] bg-[var(--color-warning-bg)]" : "border-[var(--color-border)] bg-[var(--color-ground)]"}`}>
        <span className="sub text-[13px]">{t.plan.sidePaid(t.adminUser.planOf[e.plan])}</span>
        <span className={`text-[14px] font-semibold ${s === "endsSoon" ? "text-[#8a4107]" : ""}`}>{t.plan.sideDaysLeft(e.daysLeft)}</span>
        {s === "endsSoon" && <span className="text-[13px] font-semibold text-[var(--color-primary)]">{t.plan.sideRenew}</span>}
      </Link>
    );
  return (
    <Link href="/upgrade" className={`${box} border-[var(--color-border)] bg-[var(--color-ground)]`}>
      <span className="sub text-[13px]">{t.plan.freePlan}</span>
      <span className="text-[14px] font-semibold">{t.plan.sideFreeLeft(e.left)}</span>
      <FreeBar used={e.used} limit={e.limit} label={t.plan.freeBar} />
      <span className="text-[13px] font-semibold text-[var(--color-primary)]">{s === "expired" || s === "expiredOut" ? t.plan.sideRenew : t.plan.sideUpgrade}</span>
    </Link>
  );
}
