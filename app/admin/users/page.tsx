import Link from "next/link";
import { Pagination } from "@/components/Pagination";
import { requireAdminOrNotFound } from "@/lib/admin";
import { PLAN_FILTERS, STATUS_FILTERS, inStatus, parseUserFilter, searchRows, statusCounts, type UserFilter } from "@/lib/billing/admin-users";
import { adminUsers } from "@/lib/data/admin-users";
import { getUi } from "@/lib/i18n/server";
import { clampPage, offsetOf, parsePaging } from "@/lib/pagination";
import { fmtDigits, fmtNumber } from "@/lib/text";
import { DaysLeft, PlanBadge, day } from "../ui";

// The admin's users list (approved design: artifact AxYt5JpWNPhzvoFm31Whgo, board AdminUsers):
// search by name, phone or email; status tabs with counts; plan filter; pages. All in the URL,
// so it works without JavaScript. Emails come from Clerk; no voter data is read.

export default async function AdminUsersPage({ searchParams }: PageProps<"/admin/users">) {
  const userId = await requireAdminOrNotFound();
  const params = await searchParams;
  const f = parseUserFilter(params);
  const [{ digits, t }, { rows }] = await Promise.all([getUi(userId), adminUsers(userId)]);
  const n = (v: number) => fmtNumber(v, digits);

  const found = searchRows(rows, f);
  const counts = statusCounts(found);
  const shown = found.filter((r) => inStatus(r, f.status));
  const paging = clampPage(parsePaging(params), shown.length);
  const page = shown.slice(offsetOf(paging), offsetOf(paging) + paging.size);

  // a tab keeps the search and plan; it starts again at page 1
  const tabHref = (status: UserFilter["status"]) => {
    const q = new URLSearchParams();
    if (f.q) q.set("q", f.q);
    if (f.plan !== "all") q.set("plan", f.plan);
    if (status !== "all") q.set("status", status);
    if (params.size) q.set("size", String(paging.size));
    const s = q.toString();
    return s ? `/admin/users?${s}` : "/admin/users";
  };
  const planLabel = (p: UserFilter["plan"]) => (p === "all" ? t.admin.allPlans : p === "free" ? t.admin.free : t.admin.planName[p]);

  return (
    <>
      <header className="flex flex-col gap-0.5">
        <span className="sub text-[13px]">{t.admin.title}</span>
        <h1 className="m-0 text-[30px] font-bold leading-tight">{t.admin.users}</h1>
      </header>

      <form method="get" action="/admin/users" className="flex flex-wrap items-center gap-3" role="search">
        {f.status !== "all" && <input type="hidden" name="status" value={f.status} />}
        <label className="max-w-[460px] flex-[1_1_320px]">
          <span className="sr-only">{t.admin.search}</span>
          <input type="search" name="q" defaultValue={f.q} placeholder={t.admin.searchPlaceholder} className="in !mt-0" maxLength={100} />
        </label>
        <label>
          <span className="sr-only">{t.admin.planLabel}</span>
          <select name="plan" defaultValue={f.plan} className="in !mt-0 !w-auto">
            {PLAN_FILTERS.map((p) => (
              <option key={p} value={p}>
                {planLabel(p)}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="btn">
          {t.admin.search}
        </button>
      </form>

      <nav aria-label={t.admin.statusLabel} className="flex flex-wrap gap-6 border-b border-[var(--color-border)]">
        {STATUS_FILTERS.map((s) => (
          <Link key={s} href={tabHref(s)} scroll={false} aria-current={f.status === s ? "true" : undefined} className="tab">
            {t.admin.status[s]}
            <span className="font-normal text-[var(--color-muted)]">({n(counts[s])})</span>
          </Link>
        ))}
      </nav>

      <section className="flex flex-col gap-3">
        <Pagination total={shown.length} page={paging.page} size={paging.size} digits={digits} label="users" />
        <div className="card !p-0 overflow-x-auto">
          {page.length === 0 ? (
            <p className="sub p-5">{t.admin.noUsers}</p>
          ) : (
            <table className="tbl min-w-[900px]">
              <thead>
                <tr>
                  <th scope="col">{t.admin.colUser}</th>
                  <th scope="col">{t.admin.colPhone}</th>
                  <th scope="col">{t.admin.colPlan}</th>
                  <th scope="col">{t.admin.colEnds}</th>
                  <th scope="col">{t.admin.colLeft}</th>
                  <th scope="col">{t.admin.colPdfs}</th>
                  <th scope="col">{t.admin.colJoined}</th>
                </tr>
              </thead>
              <tbody>
                {page.map((r) => {
                  const free = r.entitlement.kind === "free";
                  const out = free && r.used >= r.freeLimit;
                  return (
                    <tr key={r.id}>
                      <th scope="row" className="!font-normal !text-[var(--color-ink)]">
                        <span className="flex flex-col">
                          <Link href={`/admin/users/${r.id}`} className="font-semibold text-[var(--color-ink)] no-underline hover:underline">
                            {r.name ?? <span className="sub font-normal">{t.admin.noName}</span>}
                          </Link>
                          {r.email && <span className="sub text-[13px]">{r.email}</span>}
                        </span>
                      </th>
                      <td>{r.phone ? fmtDigits(r.phone, digits) : "—"}</td>
                      <td>
                        <PlanBadge row={r} t={t} />
                      </td>
                      <td>{r.endsAt ? day(r.endsAt, digits) : "—"}</td>
                      <td>
                        <DaysLeft row={r} t={t} />
                      </td>
                      <td className={out ? "font-semibold text-[#a1251b]" : undefined}>{free ? t.admin.used(r.used, r.freeLimit) : n(r.used)}</td>
                      <td>{day(r.joinedAt, digits)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </section>
      <p className="sub text-[13px]">{t.admin.emailNote}</p>
    </>
  );
}
