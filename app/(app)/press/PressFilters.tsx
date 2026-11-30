"use client";

import { useActionState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { LAYOUT_SPEC, SLIP_LAYOUTS } from "@/lib/slips/layout";
import { fmtDigits } from "@/lib/text";
import type { PressFilters as Filters } from "@/lib/validation/press";
import { createPressFileAction, type PressFileState } from "./actions";

export function PressFilters(props: { filters: Filters; wards: number[]; digits: "bn" | "en"; canExport: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [state, action, pending] = useActionState<PressFileState, FormData>(createPressFileAction, null);
  const f = props.filters;
  const query = (patch: Partial<Record<keyof Filters, string>> = {}) => {
    const cur: Record<string, string> = { ward: f.ward == null ? "" : String(f.ward), layout: f.layout, paper: f.paper, ...patch };
    const q = new URLSearchParams(Object.entries(cur).filter(([, v]) => v !== ""));
    const size = params.get("size"); // keep the summary's page size (page resets)
    if (size) q.set("size", size);
    return q.toString();
  };
  const update = (patch: Partial<Record<keyof Filters, string>>) => router.replace(`${pathname}?${query(patch)}`, { scroll: false });

  return (
    <form action={action} className="flex flex-col gap-5">
      <div className="card row">
        <div className="col">
          <label className="lbl">
            ওয়ার্ড
            <select className="in" name="ward" value={f.ward ?? ""} onChange={(e) => update({ ward: e.target.value })}>
              <option value="">সব</option>
              {props.wards.map((w) => (
                <option key={w} value={w}>
                  {fmtDigits(String(w).padStart(2, "0"), props.digits)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="col">
          <label className="lbl">
            ডিজাইন
            <select className="in" name="layout" value={f.layout} onChange={(e) => update({ layout: e.target.value })}>
              {SLIP_LAYOUTS.map((l) => (
                <option key={l} value={l}>
                  {LAYOUT_SPEC[l].label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="col">
          <label className="lbl">
            কাগজ
            <select className="in" name="paper" value={f.paper} onChange={(e) => update({ paper: e.target.value })}>
              <option value="A4">A4</option>
              <option value="A3">A3 (এক শিটে ২টি A4)</option>
            </select>
          </label>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button className="btn" type="submit" disabled={pending || !props.canExport}>
          {pending ? "তৈরি হচ্ছে…" : "প্রেস ফাইল তৈরি করুন"}
        </button>
        <Link className="btn o" href={`/press/print?${query()}`} aria-disabled={!props.canExport}>
          প্রিন্ট প্রিভিউ
        </Link>
        {state && (
          <p role="alert" className="text-red-700">
            {state.message}
          </p>
        )}
      </div>
    </form>
  );
}
