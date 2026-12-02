"use client";

import { useActionState } from "react";
import { SlipTextFields } from "@/components/SlipTextFields";
import { fmtDigits } from "@/lib/text";
import { SLIP_LIMITS, type ListDetails } from "@/lib/validation/slip";
import { saveDetailsAction, type SaveDetailsState } from "./actions";

export function DetailsForm({ documentId, initial, digits }: { documentId: string; initial: ListDetails; digits: "bn" | "en" }) {
  const [state, action, pending] = useActionState<SaveDetailsState, FormData>(saveDetailsAction, null);

  return (
    <form action={action} className="card flex flex-col gap-3">
      <input type="hidden" name="documentId" value={documentId} />
      <label className="lbl">
        কেন্দ্রের নাম
        <input className="in" type="text" name="centerName" maxLength={SLIP_LIMITS.centerName} defaultValue={initial.centerName ?? ""} />
      </label>
      <div className="row">
        <div className="col">
          <label className="lbl">
            ভোটার এলাকা
            <input className="in" type="text" name="areaName" maxLength={SLIP_LIMITS.areaName} defaultValue={initial.areaName ?? ""} />
          </label>
        </div>
        <div className="col">
          <label className="lbl">
            ওয়ার্ড
            <select className="in" name="wardNo" defaultValue={initial.wardNo ?? ""}>
              <option value="">—</option>
              {Array.from({ length: 99 }, (_, i) => i + 1).map((w) => (
                <option key={w} value={w}>
                  {fmtDigits(String(w).padStart(2, "0"), digits)}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>
      <SlipTextFields initial={initial} />
      <div className="mt-2 flex items-center gap-4">
        <button className="btn" type="submit" disabled={pending}>
          {pending ? "সংরক্ষণ হচ্ছে…" : "সংরক্ষণ করুন"}
        </button>
        <p role="status" aria-live="polite" className={state?.ok === false ? "text-red-700" : "text-primary"}>
          {state?.message}
        </p>
      </div>
    </form>
  );
}
