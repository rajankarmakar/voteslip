import Link from "next/link";
import { requireAdminOrNotFound } from "@/lib/admin";
import { SOON_DAYS } from "@/lib/billing/admin-users";
import { adminLog } from "@/lib/data/admin-log";
import { adminUsers } from "@/lib/data/admin-users";
import { getUi } from "@/lib/i18n/server";
import { fmtNumber } from "@/lib/text";
import { ActionBadge, UserCell, detailText, when, type Who } from "./log";
import { DaysLeft, day, today } from "./ui";

// The admin's overview (approved design: artifact AxYt5JpWNPhzvoFm31Whgo, board Main): the
// numbers, and the plans ending within a week. No voter data. Recent activity joins with the
// activity log.

function Stat({ label, value, note, tone }: { label: string; value: string; note: string; tone?: "warn" | "bad" }) {
  const color = tone === "warn" ? "text-[#8a4107]" : tone === "bad" ? "text-[#a1251b]" : "";
  return (
    <div className="card flex flex-col gap-1 !px-5">
      <span className="sub text-[14px]">{label}</span>
      <span className={`text-[32px] font-bold leading-tight ${color}`}>{value}</span>
      <span className="sub text-[13px]">{note}</span>
    </div>
  );
}

export default async function AdminOverview() {
  const userId = await requireAdminOrNotFound();
  const [{ digits, t }, { overview: o, now, rows }, recent] = await Promise.all([
    getUi(userId),
    adminUsers(userId),
    adminLog(userId, { type: "all", ownerIds: null, limit: 6, offset: 0 }),
  ]);
  const who: Who = new Map(rows.map((u) => [u.id, { name: u.name, email: u.email }]));
  const n = (v: number) => fmtNumber(v, digits);
  const methods = (["bkash", "cash", "bank"] as const).filter((m) => o.byMethod[m] > 0).sort((a, b) => o.byMethod[b] - o.byMethod[a]);
  const [top, ...rest] = methods;
  return (
    <>
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-0.5">
          <span className="sub text-[13px]">{t.admin.title}</span>
          <h1 className="m-0 text-[30px] font-bold leading-tight">{t.admin.overview}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <span className="sub text-[14px]">{today(now, digits)}</span>
          <Link href="/admin/users" className="btn no-underline">
            {t.admin.findUsers}
          </Link>
        </div>
      </header>

      <section aria-label={t.admin.numbers} className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-4">
        <Stat label={t.admin.totalUsers} value={n(o.users)} note={t.admin.newThisMonth(o.newThisMonth)} />
        <Stat label={t.admin.activeSubs} value={n(o.active)} note={t.admin.byPlan(o.byPlan["6m"], o.byPlan["12m"])} />
        <Stat label={t.admin.endingSoon(SOON_DAYS)} value={n(o.soon.length)} note={t.admin.remind} tone={o.soon.length ? "warn" : undefined} />
        <Stat label={t.admin.onFree} value={n(o.free)} note={t.admin.expiredToFree(o.expiredToFree)} />
        <Stat label={t.admin.suspended} value={n(o.suspended)} note={t.admin.pdfStopped} tone={o.suspended ? "bad" : undefined} />
        <Stat label={t.admin.revenue} value={t.admin.money(o.revenueBdt)} note={t.admin.payments(o.paymentsThisMonth)} />
        <Stat label={t.admin.pdfsThisMonth} value={n(o.pdfsThisMonth)} note={t.admin.fromFree(o.pdfsFromFree)} />
        <Stat
          label={t.admin.methods}
          value={top ? t.admin.methodCount(t.admin.method[top], o.byMethod[top]) : "—"}
          note={rest.length ? rest.map((m) => t.admin.methodCount(t.admin.method[m], o.byMethod[m])).join(" · ") : top ? "" : t.admin.noPayments}
        />
      </section>

      <div className="flex flex-wrap items-start gap-5">
      <section className="card min-w-0 flex-[2_1_520px] !p-0 overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-5 pb-3 pt-4">
          <h2 className="m-0 text-[19px]">{t.admin.endingSoon(SOON_DAYS)}</h2>
          <Link href="/admin/users?status=soon" className="text-[14px] font-semibold">
            {t.admin.seeAll}
          </Link>
        </div>
        {o.soon.length === 0 ? (
          <p className="sub px-5 pb-5">{t.admin.noneEndingSoon(SOON_DAYS)}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="tbl min-w-[520px]">
              <thead>
                <tr>
                  <th scope="col">{t.admin.colUser}</th>
                  <th scope="col">{t.admin.colPlan}</th>
                  <th scope="col">{t.admin.colEnds}</th>
                  <th scope="col">{t.admin.colLeft}</th>
                </tr>
              </thead>
              <tbody>
                {o.soon.slice(0, 10).map((r) => (
                  <tr key={r.id}>
                    <th scope="row" className="!font-semibold !text-[var(--color-ink)]">
                      <Link href={`/admin/users/${r.id}`} className="text-[var(--color-ink)] no-underline hover:underline">
                        {r.name ?? r.email ?? t.admin.noName}
                      </Link>
                    </th>
                    <td>{r.plan ? t.admin.planName[r.plan] : "—"}</td>
                    <td>{r.endsAt ? day(r.endsAt, digits) : "—"}</td>
                    <td>
                      <DaysLeft row={r} t={t} long />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section className="card flex min-w-0 flex-[1_1_300px] flex-col">
        <div className="flex items-center justify-between gap-3">
          <h2 className="m-0 text-[19px]">{t.adminLog.recent}</h2>
          <Link href="/admin/activity" className="text-[14px] font-semibold">
            {t.adminLog.fullLog}
          </Link>
        </div>
        {recent.rows.length === 0 ? (
          <p className="sub mt-3">{t.adminLog.empty}</p>
        ) : (
          <ul className="m-0 mt-1.5 list-none p-0">
            {recent.rows.map((r) => (
              <li key={`${r.src}-${r.id}`} className="flex flex-col gap-1 border-b border-[#eef2ef] py-3 last:border-b-0">
                <span className="sub flex flex-wrap items-center gap-2 text-[13px]">
                  {when(r.at, digits)} · <UserCell id={r.ownerId} who={who} t={t} />
                </span>
                <span className="flex flex-wrap items-center gap-2 text-[15px]">
                  <ActionBadge kind={r.kind} t={t} />
                  <span>{detailText(r, t, digits)}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
      </div>
      <p className="sub text-[13px]">{t.admin.noVoterData}</p>
    </>
  );
}
