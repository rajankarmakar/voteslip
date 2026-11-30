"use client";

import { useActionState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { SlipLayout } from "@/lib/slips/layout";
import { saveDesignAction, type SaveDesignState } from "./actions";

type Option = { id: string; label: string };

export function DesignPicker(props: {
  layout: SlipLayout;
  candidateId: string | null;
  formatId: string | null;
  candidates: Option[];
  formats: Option[];
  isSaved: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [state, action, pending] = useActionState<SaveDesignState, FormData>(saveDesignAction, null);

  function pick(key: "candidate" | "format", value: string) {
    const next = new URLSearchParams(params);
    next.set(key, value || "none");
    router.replace(`${pathname}?${next}`, { scroll: false });
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="row">
        <div className="col">
          <label className="lbl">
            প্রার্থী
            <select className="in" value={props.candidateId ?? ""} onChange={(e) => pick("candidate", e.target.value)}>
              <option value="">— প্রার্থী ছাড়া —</option>
              {props.candidates.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="col">
          <label className="lbl">
            ফরম্যাট
            <select className="in" value={props.formatId ?? ""} onChange={(e) => pick("format", e.target.value)}>
              <option value="">— ফরম্যাট ছাড়া —</option>
              {props.formats.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      <form action={action} className="flex flex-wrap items-center gap-4">
        <input type="hidden" name="layout" value={props.layout} />
        <input type="hidden" name="candidateId" value={props.candidateId ?? ""} />
        <input type="hidden" name="formatId" value={props.formatId ?? ""} />
        <button className="btn" type="submit" disabled={pending}>
          {pending ? "সংরক্ষণ হচ্ছে…" : "এই ডিজাইন ব্যবহার করুন"}
        </button>
        <p role="status" aria-live="polite" className={state?.ok === false ? "text-red-700" : "text-primary"}>
          {state?.message ?? (props.isSaved ? "✓ এটিই আপনার বর্তমান ডিজাইন" : "")}
        </p>
      </form>
    </div>
  );
}
