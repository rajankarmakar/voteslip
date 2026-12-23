import { requireAdminOrNotFound } from "@/lib/admin";
import { getAppSettings } from "@/lib/data/admin-settings";
import { getUi } from "@/lib/i18n/server";
import { fmtDigits } from "@/lib/text";
import { SettingsForm } from "./SettingsForm";

// Prices and payment numbers (approved design: artifact AxYt5JpWNPhzvoFm31Whgo, board
// AdminSettings), with what users will see beside them. Each save goes to the activity log.

export default async function AdminSettingsPage() {
  const adminId = await requireAdminOrNotFound();
  const [{ digits, t }, s] = await Promise.all([getUi(adminId), getAppSettings(adminId)]);
  const money = (v: number | null) => (v === null ? t.adminSettings.notSet : t.admin.money(v));
  return (
    <>
      <header className="flex flex-col gap-0.5">
        <span className="sub text-[13px]">{t.admin.title}</span>
        <h1 className="m-0 text-[30px] font-bold leading-tight">{t.adminSettings.title}</h1>
      </header>
      <div className="flex flex-wrap items-start gap-5">
        <div className="min-w-0 max-w-[760px] flex-[1_1_520px]">
          <SettingsForm
            initial={{
              price6mBdt: s.price6mBdt?.toString() ?? "",
              price12mBdt: s.price12mBdt?.toString() ?? "",
              bkashNumber: s.bkashNumber ?? "",
              contactPhone: s.contactPhone ?? "",
              paymentNote: s.paymentNote ?? "",
            }}
            freeRule={{ title: t.adminSettings.free, rule: t.adminSettings.freeRule(s.freePdfsPerMonth), who: t.adminSettings.freeWho }}
          />
        </div>
        <aside className="card flex min-w-0 flex-[1_1_320px] flex-col gap-3">
          <h2 className="m-0 text-[17px]">{t.adminSettings.preview}</h2>
          <div className="grid grid-cols-2 gap-2.5">
            <div className="flex flex-col gap-0.5 rounded-[10px] border border-[var(--color-border)] p-3">
              <span className="sub text-[13px]">{t.admin.planName["6m"]}</span>
              <span className="font-bold">{money(s.price6mBdt)}</span>
            </div>
            <div className="flex flex-col gap-0.5 rounded-[10px] border-2 border-[var(--color-primary)] p-3">
              <span className="sub text-[13px]">{t.admin.planName["12m"]}</span>
              <span className="font-bold">{money(s.price12mBdt)}</span>
            </div>
          </div>
          <span className="text-[14px]">
            {t.adminSettings.sendBkash} <strong>{s.bkashNumber ? fmtDigits(s.bkashNumber, digits) : t.adminSettings.notSet}</strong>
          </span>
          {s.paymentNote && <span className="sub whitespace-pre-line text-[14px]">{s.paymentNote}</span>}
        </aside>
      </div>
    </>
  );
}
