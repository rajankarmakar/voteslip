"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useT } from "@/lib/i18n/client";
import { saveSettingsAction } from "../actions";

// Prices and payment numbers. Typed values go to the server as they are (Bangla digits,
// commas, +88 are fine); the server checks them and logs the save.

export type SettingsValues = { price6mBdt: string; price12mBdt: string; bkashNumber: string; contactPhone: string; paymentNote: string };

export function SettingsForm({ initial, freeRule }: { initial: SettingsValues; freeRule: { title: string; rule: string; who: string } }) {
  const t = useT();
  const router = useRouter();
  const [v, setV] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const set = (k: keyof SettingsValues) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setV({ ...v, [k]: e.target.value });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    const r = await saveSettingsAction(v).catch(() => null);
    setBusy(false);
    if (r?.ok) {
      setV(r.values); // show what was stored, cleaned up
      setMsg({ ok: true, text: r.changed ? t.adminSettings.saved : t.adminSettings.unchanged });
      router.refresh();
    } else setMsg({ ok: false, text: t.adminSettings.error[r?.error ?? "failed"] });
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <section className="card flex flex-col gap-4 !px-6">
        <div className="flex flex-col gap-0.5">
          <h2 className="m-0 text-[19px]">{t.adminSettings.prices}</h2>
          <span className="sub text-[14px]">{t.adminSettings.pricesSub}</span>
        </div>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-3.5">
          <label className="text-[14px] font-medium">
            {t.adminSettings.price6m}
            <input className="in" inputMode="numeric" value={v.price6mBdt} onChange={set("price6mBdt")} maxLength={12} />
          </label>
          <label className="text-[14px] font-medium">
            {t.adminSettings.price12m}
            <input className="in" inputMode="numeric" value={v.price12mBdt} onChange={set("price12mBdt")} maxLength={12} />
          </label>
        </div>
      </section>

      <section className="card flex flex-col gap-4 !px-6">
        <div className="flex flex-col gap-0.5">
          <h2 className="m-0 text-[19px]">{t.adminSettings.payment}</h2>
          <span className="sub text-[14px]">{t.adminSettings.paymentSub}</span>
        </div>
        <label className="text-[14px] font-medium">
          {t.adminSettings.bkash}
          <input className="in" inputMode="tel" value={v.bkashNumber} onChange={set("bkashNumber")} placeholder={t.adminSettings.bkashHint} maxLength={20} />
        </label>
        <label className="text-[14px] font-medium">
          {t.adminSettings.contact} <span className="sub font-normal">{t.adminSettings.contactSub}</span>
          <input className="in" inputMode="tel" value={v.contactPhone} onChange={set("contactPhone")} maxLength={20} />
        </label>
        <label className="text-[14px] font-medium">
          {t.adminSettings.note}
          <textarea className="in resize-y" rows={3} value={v.paymentNote} onChange={set("paymentNote")} placeholder={t.adminSettings.noteHint} maxLength={500} />
        </label>
      </section>

      <section className="card flex flex-col gap-1.5 !px-6">
        <h2 className="m-0 text-[19px]">{freeRule.title}</h2>
        <span className="text-[15px]">{freeRule.rule}</span>
        <span className="sub text-[13px]">{freeRule.who}</span>
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className="btn" disabled={busy}>
          {t.adminSettings.save}
        </button>
        <span className="sub text-[13px]">{t.adminSettings.logged}</span>
      </div>
      {msg && (
        <p role={msg.ok ? "status" : "alert"} className={`m-0 text-[14px] ${msg.ok ? "text-[#0b5a41]" : "text-[#a1251b]"}`}>
          {msg.text}
        </p>
      )}
    </form>
  );
}
