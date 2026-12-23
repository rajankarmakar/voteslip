import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdminOrNotFound } from "@/lib/admin";
import { SOON_DAYS } from "@/lib/billing/admin-users";
import { adminUserDetail, clerkAccount, type EventRow } from "@/lib/data/admin-user";
import type { Dict } from "@/lib/i18n";
import { getUi } from "@/lib/i18n/server";
import { fmtDigits, fmtNumber } from "@/lib/text";
import { userIdSchema } from "@/lib/validation/admin";
import { Pill, day } from "../../ui";
import { ActivateForm, CancelButton, SuspendForm, UnsuspendButton } from "./UserActions";

// One user, for the super admin (approved design: artifact AxYt5JpWNPhzvoFm31Whgo, board
// AdminUser): plan and its progress, activate or renew after a payment, payments, PDF counts,
// the account timeline (the same one the user sees), suspend. Never any voter data.

function eventText(e: EventRow, t: Dict): string {
  const d = e.detail;
  const plan = d.plan === "6m" || d.plan === "12m" ? t.adminUser.planOf[d.plan] : "";
  const method = d.method === "cash" || d.method === "bkash" || d.method === "bank" ? t.admin.method[d.method] : "";
  switch (e.kind) {
    case "joined":
      return t.adminUser.event.joined;
    case "activated":
      return t.adminUser.event.activated(plan, method);
    case "renewed":
      return t.adminUser.event.renewed(plan, method);
    case "cancelled":
      return t.adminUser.event.cancelled;
    case "expired":
      return t.adminUser.event.expired;
    case "reminder_7d":
      return t.adminUser.event.reminder7d;
    case "reminder_1d":
      return t.adminUser.event.reminder1d;
    case "suspended":
      return t.adminUser.event.suspended(String(d.reason ?? ""));
    case "unsuspended":
      return t.adminUser.event.unsuspended;
  }
}

const dot = { good: "bg-[var(--color-primary)]", warn: "bg-[#c26a12]", bad: "bg-[#a1251b]", plain: "bg-[#8a978f]" };
const dotOf = (k: EventRow["kind"]): keyof typeof dot =>
  k === "activated" || k === "renewed" || k === "unsuspended" ? "good" : k === "suspended" ? "bad" : k.startsWith("reminder") ? "warn" : "plain";

export default async function AdminUserPage({ params }: PageProps<"/admin/users/[id]">) {
  const adminId = await requireAdminOrNotFound();
  const id = userIdSchema.safeParse((await params).id);
  if (!id.success) notFound();
  const account = await clerkAccount(id.data);
  if (!account) notFound();
  const [{ digits, t }, u] = await Promise.all([getUi(adminId), adminUserDetail(adminId, id.data)]);
  const n = (v: number) => fmtNumber(v, digits);
  const e = u.entitlement;
  const now = u.now.getTime();
  const soon = e.kind === "paid" && e.daysLeft <= SOON_DAYS;
  const span = (a: Date, b: Date) => `${day(a, digits)} – ${day(b, digits)}`;
  const progress = u.run ? Math.min(100, Math.max(0, Math.round(((now - u.run.startsAt.getTime()) / (u.run.endsAt.getTime() - u.run.startsAt.getTime())) * 100))) : 0;
  const initials = (u.name ?? account.email ?? "?").trim().slice(0, 2);
  const freeLimit = e.kind === "free" ? e.limit : null;

  return (
    <>
      <Link href="/admin/users" className="text-[14px] font-semibold no-underline">
        {t.adminUser.back}
      </Link>

      <section className="card flex flex-wrap items-center justify-between gap-4 !px-6 !py-5">
        <div className="flex min-w-0 items-center gap-4">
          <span aria-hidden="true" className="inline-flex h-14 w-14 flex-none items-center justify-center rounded-full bg-[var(--color-primary-tint)] text-[22px] font-bold text-[#0b5a41]">
            {initials}
          </span>
          <div className="flex min-w-0 flex-col gap-1">
            <h1 className="m-0 text-[26px] leading-tight">{u.name ?? account.email ?? t.admin.noName}</h1>
            <span className="sub text-[14px]">
              {[account.email, u.phone ? fmtDigits(u.phone, digits) : null, t.adminUser.joined(day(account.joinedAt, digits))].filter(Boolean).join(" · ")}
            </span>
            <span className="flex flex-wrap gap-1.5">
              {u.run ? <Pill kind="ok">{t.admin.planActive(t.admin.planName[u.run.plan])}</Pill> : <Pill kind="plain">{t.admin.free}</Pill>}
              {e.kind === "paid" && <Pill kind={soon ? "warn" : "plain"}>{t.admin.daysLeft(e.daysLeft)}</Pill>}
              {u.suspended ? <Pill kind="bad">{t.admin.suspended}</Pill> : <Pill kind="plain">{t.adminUser.accountOn}</Pill>}
            </span>
          </div>
        </div>
        <div className="flex flex-wrap items-start gap-2.5">
          <a href="#activate" className="btn no-underline">
            {u.run ? t.adminUser.renew : t.adminUser.activate}
          </a>
          {u.run && <CancelButton userId={id.data} />}
          {!u.suspended && (
            <a href="#suspend" className="btn o no-underline !border-[#a1251b] !text-[#a1251b]">
              {t.adminUser.suspend}
            </a>
          )}
        </div>
      </section>

      <div className="flex flex-wrap items-start gap-5">
        <div className="flex min-w-0 flex-[2_1_560px] flex-col gap-5">
          <section className="card flex flex-col gap-3 !px-6">
            <h2 className="m-0 text-[19px]">{t.adminUser.currentPlan}</h2>
            {u.run ? (
              <>
                <div className="grid grid-cols-[repeat(auto-fit,minmax(120px,1fr))] gap-3">
                  {[
                    [t.adminUser.plan, t.admin.planName[u.run.plan]],
                    [t.adminUser.start, day(u.run.startsAt, digits)],
                    [t.adminUser.end, day(u.run.endsAt, digits)],
                    [t.adminUser.left, e.kind === "paid" ? t.admin.days(e.daysLeft) : "—"],
                  ].map(([k, v], i) => (
                    <div key={k} className="flex flex-col">
                      <span className="sub text-[13px]">{k}</span>
                      <span className={`text-[17px] font-semibold ${i === 3 && soon ? "text-[#8a4107]" : ""}`}>{v}</span>
                    </div>
                  ))}
                </div>
                <div role="progressbar" aria-label={t.adminUser.progress} aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} className="h-2.5 overflow-hidden rounded-[5px] bg-[var(--color-primary-tint)]">
                  <div className={`h-2.5 ${soon ? "bg-[#c26a12]" : "bg-[var(--color-primary)]"}`} style={{ width: `${progress}%` }} />
                </div>
              </>
            ) : (
              <p className="sub m-0">{e.kind === "free" ? t.adminUser.noPlan(e.used, e.limit) : "—"}</p>
            )}
          </section>

          <section id="activate" className="card flex scroll-mt-6 flex-col gap-4 !px-6">
            <div className="flex flex-col gap-0.5">
              <h2 className="m-0 text-[19px]">{t.adminUser.formTitle}</h2>
              <span className="sub text-[14px]">{t.adminUser.formSub}</span>
            </div>
            <ActivateForm
              userId={id.data}
              renewing={u.run !== null}
              prices={{ "6m": u.prices["6m"]?.toString() ?? null, "12m": u.prices["12m"]?.toString() ?? null }}
              periods={{ "6m": span(u.next["6m"].startsAt, u.next["6m"].endsAt), "12m": span(u.next["12m"].startsAt, u.next["12m"].endsAt) }}
            />
          </section>

          <section className="card !p-0 overflow-hidden">
            <h2 className="m-0 px-5 pb-3 pt-4 text-[19px]">{t.adminUser.history}</h2>
            {u.payments.length === 0 ? (
              <p className="sub px-5 pb-5">{t.adminUser.noPayments}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="tbl min-w-[640px]">
                  <thead>
                    <tr>
                      <th scope="col">{t.adminUser.colDate}</th>
                      <th scope="col">{t.adminUser.plan}</th>
                      <th scope="col">{t.adminUser.colPeriod}</th>
                      <th scope="col">{t.adminUser.colAmount}</th>
                      <th scope="col">{t.adminUser.colMethod}</th>
                      <th scope="col">{t.adminUser.colRef}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {u.payments.map((p) => (
                      <tr key={p.id}>
                        <th scope="row" className="!font-normal !text-[var(--color-ink)]">
                          {day(p.createdAt, digits)}
                        </th>
                        <td>{t.admin.planName[p.plan]}</td>
                        <td>
                          {span(p.startsAt, p.endsAt)}
                          {p.cancelledAt && (
                            <>
                              {" "}
                              <Pill kind="bad">{t.adminUser.cancelled}</Pill>
                            </>
                          )}
                        </td>
                        <td>{t.admin.money(p.amountBdt)}</td>
                        <td>{t.admin.method[p.method]}</td>
                        <td className="font-mono text-[13px]" title={p.note ?? undefined}>
                          {p.reference ?? "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>

        <div className="flex min-w-0 flex-[1_1_300px] flex-col gap-5">
          <section className="card flex flex-col gap-2.5">
            <h2 className="m-0 text-[19px]">{t.adminUser.usage}</h2>
            <div className="grid grid-cols-2 gap-2.5">
              <div className="flex flex-col">
                <span className="text-[24px] font-bold">{freeLimit !== null ? t.admin.used(u.pdfs.thisMonth, freeLimit) : n(u.pdfs.thisMonth)}</span>
                <span className="sub text-[13px]">{t.adminUser.thisMonth}</span>
              </div>
              <div className="flex flex-col">
                <span className="text-[24px] font-bold">{n(u.pdfs.total)}</span>
                <span className="sub text-[13px]">{t.adminUser.total}</span>
              </div>
            </div>
            <span className="sub text-[13px]">{t.adminUser.usageNote}</span>
          </section>

          <section className="card flex flex-col gap-3">
            <h2 className="m-0 text-[19px]">{t.adminUser.timeline}</h2>
            <span className="sub text-[13px]">{t.adminUser.timelineNote}</span>
            <ol className="m-0 ml-[5px] list-none border-l-2 border-[#e3e9e5] p-0 pt-1">
              {u.run && (
                <li className="relative pb-4 pl-5">
                  <span aria-hidden="true" className="absolute -left-[7px] top-1.5 h-3 w-3 rounded-full border-2 border-[#c26a12] bg-white" />
                  <span className="flex flex-col gap-0.5">
                    <span className="sub text-[13px]">
                      <Pill kind="warn">{t.adminUser.upcoming}</Pill> {day(u.run.endsAt, digits)}
                    </span>
                    <span className="text-[15px]">{t.adminUser.endsThenFree(freeLimit ?? 3)}</span>
                  </span>
                </li>
              )}
              {u.events.map((ev) => (
                <li key={ev.id} className="relative pb-4 pl-5">
                  <span aria-hidden="true" className={`absolute -left-[7px] top-1.5 h-3 w-3 rounded-full ${dot[dotOf(ev.kind)]}`} />
                  <span className="flex flex-col gap-0.5">
                    <span className="sub text-[13px]">{day(ev.at, digits)}</span>
                    <span className="text-[15px]">{eventText(ev, t)}</span>
                  </span>
                </li>
              ))}
              <li className="relative pb-1 pl-5">
                <span aria-hidden="true" className={`absolute -left-[7px] top-1.5 h-3 w-3 rounded-full ${dot.plain}`} />
                <span className="flex flex-col gap-0.5">
                  <span className="sub text-[13px]">{day(account.joinedAt, digits)}</span>
                  <span className="text-[15px]">{t.adminUser.event.joined}</span>
                </span>
              </li>
            </ol>
          </section>

          <section id="suspend" className="card flex scroll-mt-6 flex-col gap-3 !border-[#f0c9c4]">
            {u.suspended ? (
              <>
                <h2 className="m-0 text-[19px] text-[#a1251b]">{t.adminUser.suspendedTitle}</h2>
                {u.suspendReason && <span className="text-[14px]">{t.adminUser.because(u.suspendReason)}</span>}
                <UnsuspendButton userId={id.data} />
              </>
            ) : (
              <>
                <h2 className="m-0 text-[19px] text-[#a1251b]">{t.adminUser.suspendTitle}</h2>
                <span className="sub text-[14px]">{t.adminUser.suspendSub}</span>
                <SuspendForm userId={id.data} />
              </>
            )}
          </section>
        </div>
      </div>
    </>
  );
}
