import { Pagination } from "@/components/Pagination";
import { requireAdminOrNotFound } from "@/lib/admin";
import { parseUserFilter, searchRows } from "@/lib/billing/admin-users";
import { LOG_TYPES, adminLog, type LogType } from "@/lib/data/admin-log";
import { adminUsers } from "@/lib/data/admin-users";
import { getUi } from "@/lib/i18n/server";
import { offsetOf, parsePaging } from "@/lib/pagination";
import { ActionBadge, UserCell, detailText, when, type Who } from "../log";

// The activity log (approved design: artifact AxYt5JpWNPhzvoFm31Whgo, board AdminActivity):
// every plan change, cancel, suspension, automatic expiry and price change, newest first,
// filtered by kind and by user. Read-only. Filters live in the URL (works without JS).

export default async function AdminActivityPage({ searchParams }: PageProps<"/admin/activity">) {
  const adminId = await requireAdminOrNotFound();
  const params = await searchParams;
  const rawType = Array.isArray(params.type) ? params.type[0] : params.type;
  const type: LogType = LOG_TYPES.find((x) => x === rawType) ?? "all";
  const { q } = parseUserFilter(params);
  const paging = parsePaging(params);
  const [{ digits, t }, { rows: users }] = await Promise.all([getUi(adminId), adminUsers(adminId)]);
  const who: Who = new Map(users.map((u) => [u.id, { name: u.name, email: u.email }]));
  const ownerIds = q ? searchRows(users, { q, status: "all", plan: "all" }).map((u) => u.id) : null;
  const log = await adminLog(adminId, { type, ownerIds, limit: paging.size, offset: offsetOf(paging) });

  return (
    <>
      <header className="flex flex-col gap-0.5">
        <span className="sub text-[13px]">{t.admin.title}</span>
        <h1 className="m-0 text-[30px] font-bold leading-tight">{t.adminLog.title}</h1>
      </header>

      <form method="get" action="/admin/activity" role="search" className="flex flex-wrap items-center gap-3">
        <label>
          <span className="sr-only">{t.adminLog.typeLabel}</span>
          <select name="type" defaultValue={type} className="in !mt-0 !w-auto">
            {LOG_TYPES.map((x) => (
              <option key={x} value={x}>
                {t.adminLog.type[x]}
              </option>
            ))}
          </select>
        </label>
        <label className="max-w-[400px] flex-[1_1_280px]">
          <span className="sr-only">{t.adminLog.userSearch}</span>
          <input type="search" name="q" defaultValue={q} placeholder={t.adminLog.userSearchHint} className="in !mt-0" maxLength={100} />
        </label>
        <button type="submit" className="btn">
          {t.adminLog.filter}
        </button>
      </form>

      <section className="flex flex-col gap-3">
        <Pagination total={log.total} page={paging.page} size={paging.size} digits={digits} />
        <div className="card !p-0 overflow-x-auto">
          {log.rows.length === 0 ? (
            <p className="sub p-5">{t.adminLog.empty}</p>
          ) : (
            <table className="tbl min-w-[820px]">
              <thead>
                <tr>
                  <th scope="col">{t.adminLog.colTime}</th>
                  <th scope="col">{t.adminLog.colAction}</th>
                  <th scope="col">{t.adminLog.colUser}</th>
                  <th scope="col">{t.adminLog.colDetail}</th>
                </tr>
              </thead>
              <tbody>
                {log.rows.map((r) => (
                  <tr key={`${r.src}-${r.id}`}>
                    <th scope="row" className="whitespace-nowrap !font-normal !text-[var(--color-ink)]">
                      {when(r.at, digits)}
                    </th>
                    <td>
                      <ActionBadge kind={r.kind} t={t} />
                    </td>
                    <td>
                      <UserCell id={r.ownerId} who={who} t={t} />
                    </td>
                    <td>{detailText(r, t, digits)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
      <p className="sub text-[13px]">{t.adminLog.readOnly}</p>
    </>
  );
}
