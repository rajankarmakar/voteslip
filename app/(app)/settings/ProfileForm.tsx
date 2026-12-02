"use client";

import { useActionState } from "react";
import type { ProfileInput } from "@/lib/validation/settings";
import { saveProfileAction, type SaveProfileState } from "./actions";

/** "প্রোফাইল": name, phone and address are ours; the email comes from the login and can't change here. */
export function ProfileForm({ initial, email }: { initial: ProfileInput; email: string | null }) {
  const [state, action, pending] = useActionState<SaveProfileState, FormData>(saveProfileAction, null);
  const letter = (initial.fullName || email || "আ").trim().charAt(0).toUpperCase();

  return (
    <form action={action} className="card flex flex-col gap-4 !p-[22px]" aria-labelledby="h-profile">
      <div className="flex items-center gap-3.5">
        <span aria-hidden="true" className="inline-flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-[var(--color-primary-tint)] text-xl font-bold text-[#0b5a41]">
          {letter}
        </span>
        <div>
          <h2 id="h-profile" className="!mb-0 text-lg font-bold">
            প্রোফাইল
          </h2>
          <p className="sub text-[13px]">আপনার নাম ও যোগাযোগের তথ্য</p>
        </div>
      </div>

      <label className="lbl">
        নাম
        <input className="in" type="text" name="fullName" autoComplete="name" placeholder="আপনার পুরো নাম" maxLength={100} defaultValue={initial.fullName ?? ""} />
      </label>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-3.5">
        <label className="lbl">
          ইমেইল <span className="font-normal text-[var(--color-muted)]">(লগইনের ইমেইল)</span>
          <span className="relative block">
            <input
              className="in !cursor-default !border-[var(--color-border)] !bg-[#f1f4f1] !pr-10 !text-[#3b4a42]"
              type="email"
              value={email ?? ""}
              readOnly
              aria-readonly="true"
              tabIndex={-1}
            />
            <svg className="absolute right-3.5 top-[18px]" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#52625a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="5" y="11" width="14" height="10" rx="2" />
              <path d="M8 11V7a4 4 0 0 1 8 0v4" />
            </svg>
          </span>
        </label>
        <label className="lbl">
          ফোন
          <input className="in" type="tel" name="phone" autoComplete="tel" inputMode="tel" placeholder="০১XXXXXXXXX" maxLength={20} defaultValue={initial.phone ?? ""} />
        </label>
      </div>

      <label className="lbl">
        ঠিকানা
        <textarea className="in resize-y" name="address" rows={3} autoComplete="street-address" placeholder="বাড়ি, রাস্তা, এলাকা, জেলা" maxLength={300} defaultValue={initial.address ?? ""} />
      </label>

      <div className="flex flex-wrap items-center gap-3.5">
        <button className="btn" type="submit" disabled={pending}>
          {pending ? "সংরক্ষণ হচ্ছে…" : "সংরক্ষণ করুন"}
        </button>
        {state ? (
          <p role="status" aria-live="polite" className={`text-[14px] ${state.ok ? "font-semibold text-[var(--color-primary)]" : "text-red-700"}`}>
            {state.message}
          </p>
        ) : (
          <span className="sub text-[13px]">ইমেইল লগইন থেকে আসে — এখানে বদলানো যায় না</span>
        )}
      </div>
    </form>
  );
}
