"use client";

import { useActionState, useState } from "react";
import { useLang, useT } from "@/lib/i18n/client";
import { confirmsDeleteAll, DELETE_ALL_CONFIRM } from "@/lib/validation/settings";
import { deleteAllDataAction, type DeleteAllState } from "./actions";

export function DeleteAllData() {
  const [state, action, pending] = useActionState<DeleteAllState, FormData>(deleteAllDataAction, null);
  const [typed, setTyped] = useState("");
  const t = useT();
  const word = DELETE_ALL_CONFIRM[useLang().lang];
  const error = state && { confirm: t.settings.confirmMismatch(word), rate_limited: t.common.rateLimited, failed: t.settings.deleteAllFailed }[state.error];
  return (
    <form action={action} className="card flex flex-col gap-3" style={{ borderColor: "#F1B5AE" }}>
      <h2 className="text-red-800">{t.settings.deleteAll}</h2>
      <p className="sub">{t.settings.deleteAllSub}</p>
      <label className="lbl max-w-80">
        {t.settings.typeToConfirm} <b>{word}</b>
        <input
          className="in"
          type="text"
          name="confirm"
          autoComplete="off"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
        />
      </label>
      <div className="flex flex-wrap items-center gap-4">
        <button
          className="btn"
          style={{ background: "#B42318" }}
          type="submit"
          disabled={pending || !confirmsDeleteAll(typed)}
        >
          {pending ? t.common.deleting : t.settings.deleteAllButton}
        </button>
        {error && (
          <p role="alert" className="text-red-700">
            {error}
          </p>
        )}
      </div>
    </form>
  );
}
