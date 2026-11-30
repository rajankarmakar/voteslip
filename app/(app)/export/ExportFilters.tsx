"use client";

import { useActionState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { LAYOUT_SPEC, SLIP_LAYOUTS } from "@/lib/slips/layout";
import { fmtDigits } from "@/lib/text";
import type { ExportFilters as Filters } from "@/lib/validation/export";
import { createExportAction, type CreateExportState } from "./actions";

export function ExportFilters(props: {
  filters: Filters;
  options: { ward: number | null; area: string | null }[];
  digits: "bn" | "en";
  summary: string;
  canExport: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [state, action, pending] = useActionState<CreateExportState, FormData>(createExportAction, null);
  const f = props.filters;

  const wards = [...new Set(props.options.map((o) => o.ward).filter((w): w is number => w != null))];
  const areas = [
    ...new Set(
      props.options.filter((o) => f.ward == null || o.ward === f.ward).map((o) => o.area).filter((a): a is string => !!a),
    ),
  ];

  /** Filters live in the URL so the server recomputes the count. */
  function update(patch: Partial<Record<keyof Filters, string>>) {
    const cur: Record<string, string> = {
      ward: f.ward == null ? "" : String(f.ward),
      area: f.area ?? "",
      gender: f.gender,
      layout: f.layout,
      includeReview: f.includeReview ? "on" : "",
      ...patch,
    };
    if ("ward" in patch) cur.area = "";
    const q = new URLSearchParams(Object.entries(cur).filter(([, v]) => v !== ""));
    const size = params.get("size"); // keep the history table's page size (page resets)
    if (size) q.set("size", size);
    router.replace(`${pathname}?${q}`, { scroll: false });
  }

  return (
    <form action={action} className="flex flex-col gap-5">
      <div className="card">
        <div className="row">
          <div className="col">
            <label className="lbl">
              ওয়ার্ড
              <select className="in" name="ward" value={f.ward ?? ""} onChange={(e) => update({ ward: e.target.value })}>
                <option value="">সব ওয়ার্ড</option>
                {wards.map((w) => (
                  <option key={w} value={w}>
                    {fmtDigits(String(w).padStart(2, "0"), props.digits)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="col">
            <label className="lbl">
              এলাকা
              <select className="in" name="area" value={f.area ?? ""} onChange={(e) => update({ area: e.target.value })}>
                <option value="">সব এলাকা</option>
                {areas.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="col">
            <label className="lbl">
              লিঙ্গ
              <select className="in" name="gender" value={f.gender} onChange={(e) => update({ gender: e.target.value })}>
                <option value="all">সবাই</option>
                <option value="male">পুরুষ</option>
                <option value="female">মহিলা</option>
              </select>
            </label>
          </div>
          <div className="col">
            <label className="lbl">
              লেআউট
              <select className="in" name="layout" value={f.layout} onChange={(e) => update({ layout: e.target.value })}>
                {SLIP_LAYOUTS.map((l) => (
                  <option key={l} value={l}>
                    {LAYOUT_SPEC[l].label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
        <label className="lbl mt-2 flex min-h-11 flex-row items-center gap-2">
          <input
            type="checkbox"
            name="includeReview"
            checked={f.includeReview}
            onChange={(e) => update({ includeReview: e.target.checked ? "on" : "" })}
            className="size-4 accent-primary"
          />
          যাচাই বাকি থাকা ভোটারদেরও স্লিপ দিন
        </label>
        <p className="sub mt-3" aria-live="polite">
          {props.summary}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-4">
        <button className="btn" type="submit" disabled={pending || !props.canExport}>
          {pending ? "তৈরি হচ্ছে…" : "পিডিএফ তৈরি করুন"}
        </button>
        {state && (
          <p role="alert" className="text-red-700">
            {state.message}
          </p>
        )}
      </div>
    </form>
  );
}
