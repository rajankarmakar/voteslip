"use client";

import { useActionState, useState } from "react";
import type { SettingsInput } from "@/lib/validation/settings";
import { saveSettings, type SaveSettingsState } from "./actions";

const SERIAL_OPTIONS = [
  { value: "list_order", label: "তালিকার ক্রম অনুযায়ী" },
  { value: "restart_1", label: "নতুন করে ১ থেকে" },
  { value: "custom_start", label: "নির্দিষ্ট নম্বর থেকে শুরু" },
] as const;

export function SettingsForm({ initial }: { initial: SettingsInput }) {
  const [state, action, pending] = useActionState<SaveSettingsState, FormData>(saveSettings, null);
  const [serialMode, setSerialMode] = useState(initial.serialMode);

  return (
    <form action={action} className="flex flex-col gap-5">
      <fieldset className="card">
        <legend className="sr-only">স্লিপের ক্রমিক নম্বর</legend>
        <h2>স্লিপের ক্রমিক নম্বর</h2>
        <div className="flex flex-col gap-1">
          {SERIAL_OPTIONS.map((o) => (
            <label key={o.value} className="lbl flex min-h-11 items-center gap-2">
              <input
                type="radio"
                name="serialMode"
                value={o.value}
                checked={serialMode === o.value}
                onChange={() => setSerialMode(o.value)}
                className="size-4 accent-primary"
              />
              {o.label}
            </label>
          ))}
        </div>
        {serialMode === "custom_start" && (
          <label className="lbl mt-2 max-w-60">
            শুরুর নম্বর
            <input
              className="in"
              type="number"
              name="serialStart"
              min={1}
              max={999999}
              required
              defaultValue={initial.serialStart}
            />
          </label>
        )}
      </fieldset>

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
              ডিফল্ট কাগজ
              <select className="in" name="paper" defaultValue={initial.paper}>
                <option value="A4">A4</option>
                <option value="A3">A3</option>
              </select>
            </label>
          </div>
          <div className="col">
            <label className="lbl">
              ডিফল্ট লেআউট
              <select className="in" name="defaultLayout" defaultValue={initial.defaultLayout}>
                <option value="four_per_page">৪ ভোটার / পাতা</option>
                <option value="six_per_page">৬ ভোটার / পাতা</option>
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
