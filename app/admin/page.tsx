import { requireAdminOrNotFound } from "@/lib/admin";
import { getUi } from "@/lib/i18n/server";

// The admin's home. Its numbers (users, plans, PDFs this month) come with the users list.
export default async function AdminOverview() {
  const userId = await requireAdminOrNotFound();
  const { t } = await getUi(userId);
  return (
    <>
      <header className="flex flex-col gap-0.5">
        <span className="sub text-[13px]">{t.admin.title}</span>
        <h1 className="m-0 text-[30px] font-bold leading-tight">{t.admin.overview}</h1>
      </header>
      <p className="sub text-[13px]">{t.admin.noVoterData}</p>
    </>
  );
}
