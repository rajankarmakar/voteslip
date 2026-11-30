"use client";

import { useState, useTransition } from "react";
import { deleteDocumentAction } from "./actions";

/** Two-step delete (no browser confirm dialog): first click arms, second click deletes. */
export function DeleteButton({ id, label }: { id: string; label: string }) {
  const [armed, setArmed] = useState(false);
  const [failed, setFailed] = useState(false);
  const [pending, start] = useTransition();

  if (!armed) {
    return (
      <button type="button" className="btn o" onClick={() => setArmed(true)} aria-label={`${label} মুছুন`}>
        মুছুন
      </button>
    );
  }
  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        className="btn"
        style={{ background: "#B42318" }}
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await deleteDocumentAction(id);
            if (!r.ok) setFailed(true);
          })
        }
      >
        {pending ? "মুছছে…" : "নিশ্চিত, মুছুন"}
      </button>
      <button type="button" className="btn o" disabled={pending} onClick={() => setArmed(false)}>
        বাতিল
      </button>
      {failed && <span className="text-red-700">মোছা যায়নি</span>}
    </span>
  );
}
