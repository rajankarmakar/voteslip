"use client";

import { useActionState } from "react";
import { SlipTextFields } from "@/components/SlipTextFields";
import type { SettingsInput } from "@/lib/validation/settings";
import { saveSettings, type SaveSettingsState } from "./actions";

export function SettingsForm({ initial }: { initial: SettingsInput }) {
  const [state, action, pending] = useActionState<SaveSettingsState, FormData>(saveSettings, null);

  return (
    <form action={action} className="flex flex-col gap-5">
      <div className="card flex flex-col gap-3">
        <div>
          <h2>স্লিপের লেখা</h2>
          <p className="sub text-[13px]">নতুন তালিকা এই লেখা দিয়ে শুরু হয়; প্রতিটি তালিকায় আলাদা করে বদলানো যায়</p>
        </div>
        <SlipTextFields initial={initial} />
      </div>
      <div className="card">
        <div className="row">
          <div className="col">
            <label className="lbl">
              সংখ্যা
              <select className="in" name="digits" defaultValue={initial.digits}>
                <option value="bn">বাংলা (১২৩)</option>
                <option value="en">ইংরেজি (123)</option>
              </select>
            </label>
          </div>
          <div className="col">
            <label className="lbl">
              OCR ভাষা
              <select className="in" name="ocrLang" defaultValue={initial.ocrLang}>
                <option value="ben">বাংলা</option>
                <option value="ben+eng">বাংলা + ইংরেজি</option>
              </select>
            </label>
          </div>
          <div className="col">
            <label className="lbl">
              তালিকা সংরক্ষণ (দিন)
              <input
                className="in"
                type="number"
                name="retentionDays"
                min={1}
                max={365}
                required
                defaultValue={initial.retentionDays}
              />
            </label>
            <p className="sub mt-1 text-[13px]">এর পরে ভোটার তালিকা স্বয়ংক্রিয়ভাবে মুছে যাবে</p>
          </div>
        </div>
        <div className="mt-3 flex items-center gap-4">
          <button className="btn" type="submit" disabled={pending}>
            {pending ? "সংরক্ষণ হচ্ছে…" : "সংরক্ষণ করুন"}
          </button>
          <p role="status" aria-live="polite" className={state?.ok === false ? "text-red-700" : "text-primary"}>
            {state?.message}
          </p>
        </div>
      </div>
    </form>
  );
}
