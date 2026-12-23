"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useT } from "@/lib/i18n/client";
import { activateAction, cancelAction, suspendAction, unsuspendAction } from "../../actions";

// The admin's forms on one user's page. Each calls a Server Action (which checks the admin
// again), shows the outcome, and refreshes the page so the plan and timeline update.

type Plan = "6m" | "12m";
type Method = "bkash" | "cash" | "bank";
type Outcome = { ok: boolean; text: string } | null;

function useRun() {
  const t = useT();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Outcome>(null);
  async function run(call: () => Promise<{ ok: true } | { ok: false; error: string }>, saved: string) {
    setBusy(true);
    setMsg(null);
    const r = await call().catch(() => null);
    setBusy(false);
    if (r?.ok) {
      setMsg({ ok: true, text: saved });
      router.refresh();
      return true;
    }
    const code = r && !r.ok ? r.error : "failed";
    setMsg({ ok: false, text: t.adminUser.error[code as keyof typeof t.adminUser.error] ?? t.adminUser.error.failed });
    return false;
  }
  return { busy, msg, run };
}

function Message({ msg }: { msg: Outcome }) {
  if (!msg) return null;
  return (
    <p role={msg.ok ? "status" : "alert"} className={`m-0 text-[14px] ${msg.ok ? "text-[#0b5a41]" : "text-[#a1251b]"}`}>
      {msg.text}
    </p>
  );
}

const choice = (on: boolean) =>
  `flex min-h-11 cursor-pointer items-center gap-2.5 rounded-[10px] px-4 py-2 ${on ? "border-2 border-[var(--color-primary)] bg-[var(--color-primary-tint)]" : "border border-[#c9c9c2] bg-white"}`;

export function ActivateForm({
  userId,
  renewing,
  prices,
  periods,
}: {
  userId: string;
  renewing: boolean;
  prices: Record<Plan, string | null>;
  /** the new period's dates for each plan, already formatted */
  periods: Record<Plan, string>;
}) {
  const t = useT();
  const { busy, msg, run } = useRun();
  const [plan, setPlan] = useState<Plan>("6m");
  const [method, setMethod] = useState<Method>("bkash");
  const [amount, setAmount] = useState(prices["6m"] ?? "");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");

  function pick(p: Plan) {
    setPlan(p);
    if (prices[p] !== null) setAmount(prices[p]!);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const ok = await run(() => activateAction({ userId, plan, method, amountBdt: amount, reference, note }), t.adminUser.saved.activate);
    if (ok) {
      setReference("");
      setNote("");
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <fieldset className="m-0 border-0 p-0">
        <legend className="pb-2 text-[14px] font-medium">{t.adminUser.plan}</legend>
        <div className="flex flex-wrap gap-2.5">
          {(["6m", "12m"] as const).map((p) => (
            <label key={p} className={choice(plan === p)}>
              <input type="radio" name="plan" checked={plan === p} onChange={() => pick(p)} />
              <span className="flex flex-col">
                <span className="font-semibold">{t.admin.planName[p]}</span>
                <span className="sub text-[13px]">{prices[p] !== null ? t.admin.money(Number(prices[p])) : t.adminUser.priceNotSet}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="m-0 border-0 p-0">
        <legend className="pb-2 text-[14px] font-medium">{t.adminUser.method}</legend>
        <div className="flex flex-wrap gap-2.5">
          {(["cash", "bkash", "bank"] as const).map((m) => (
            <label key={m} className={choice(method === m)}>
              <input type="radio" name="method" checked={method === m} onChange={() => setMethod(m)} />
              {t.adminUser.methodLong[m]}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-3.5">
        <label className="text-[14px] font-medium">
          {t.adminUser.amount}
          <input className="in" inputMode="numeric" required value={amount} onChange={(e) => setAmount(e.target.value)} maxLength={12} />
        </label>
        <label className="text-[14px] font-medium">
          {t.adminUser.refLabel[method]} <span className="sub font-normal">{t.adminUser.optional}</span>
          <input className="in" value={reference} onChange={(e) => setReference(e.target.value)} placeholder={t.adminUser.refHint[method]} maxLength={64} />
        </label>
      </div>
      <label className="text-[14px] font-medium">
        {t.adminUser.note} <span className="sub font-normal">{t.adminUser.optional}</span>
        <input className="in" value={note} onChange={(e) => setNote(e.target.value)} placeholder={t.adminUser.noteHint} maxLength={300} />
      </label>
      <div className="flex flex-wrap items-center justify-between gap-3.5 rounded-[10px] bg-[var(--color-ground)] px-4 py-3.5">
        <span className="flex flex-col gap-0.5">
          <span className="sub text-[13px]">{t.adminUser.newPeriod}</span>
          <span className="text-[16px] font-semibold">{periods[plan]}</span>
          <span className="sub text-[13px]">
            {renewing ? t.adminUser.afterCurrent : t.adminUser.fromToday} · {t.adminUser.methodLong[method]}
          </span>
        </span>
        <button type="submit" className="btn" disabled={busy}>
          {renewing ? t.adminUser.renew : t.adminUser.activate}
        </button>
      </div>
      <Message msg={msg} />
    </form>
  );
}

export function CancelButton({ userId }: { userId: string }) {
  const t = useT();
  const { busy, msg, run } = useRun();
  const [asking, setAsking] = useState(false);
  return (
    <div className="flex flex-col gap-2">
      {asking ? (
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="text-[14px] font-medium">{t.adminUser.cancelSure}</span>
          <button
            type="button"
            className="btn !bg-[#a1251b]"
            disabled={busy}
            onClick={async () => {
              await run(() => cancelAction({ userId }), t.adminUser.saved.cancel);
              setAsking(false);
            }}
          >
            {t.adminUser.cancelYes}
          </button>
          <button type="button" className="btn o" onClick={() => setAsking(false)}>
            {t.adminUser.keep}
          </button>
        </div>
      ) : (
        <button type="button" className="btn o" onClick={() => setAsking(true)}>
          {t.adminUser.cancel}
        </button>
      )}
      <Message msg={msg} />
    </div>
  );
}

export function SuspendForm({ userId }: { userId: string }) {
  const t = useT();
  const { busy, msg, run } = useRun();
  const [reason, setReason] = useState("");
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await run(() => suspendAction({ userId, reason }), t.adminUser.saved.suspend)) setReason("");
      }}
    >
      <label className="text-[14px] font-medium">
        {t.adminUser.reason}
        <textarea className="in resize-y" rows={3} required maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t.adminUser.reasonHint} />
      </label>
      <button type="submit" className="btn o self-start !border-[#a1251b] !text-[#a1251b]" disabled={busy}>
        {t.adminUser.suspend}
      </button>
      <Message msg={msg} />
    </form>
  );
}

export function UnsuspendButton({ userId }: { userId: string }) {
  const t = useT();
  const { busy, msg, run } = useRun();
  return (
    <div className="flex flex-col gap-2">
      <button type="button" className="btn o self-start" disabled={busy} onClick={() => run(() => unsuspendAction({ userId }), t.adminUser.saved.unsuspend)}>
        {t.adminUser.unsuspend}
      </button>
      <Message msg={msg} />
    </div>
  );
}
