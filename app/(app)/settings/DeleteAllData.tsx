"use client";

import { useActionState, useState } from "react";
import { DELETE_ALL_CONFIRM } from "@/lib/validation/settings";
import { deleteAllDataAction, type DeleteAllState } from "./actions";

export function DeleteAllData() {
  const [state, action, pending] = useActionState<DeleteAllState, FormData>(deleteAllDataAction, null);
  const [typed, setTyped] = useState("");
  return (
    <form action={action} className="card flex flex-col gap-3" style={{ borderColor: "#F1B5AE" }}>
      <h2 className="text-red-800">সব ডেটা মুছে ফেলুন</h2>
      <p className="sub">
        আপনার সব ভোটার তালিকা, ভোটার, প্রার্থী ও ছবি, ফরম্যাট, পিডিএফের ইতিহাস ও সেটিংস স্থায়ীভাবে মুছে যাবে। এটি আর ফেরানো যাবে না।
        আপনার লগইন অ্যাকাউন্ট থাকবে।
      </p>
      <label className="lbl max-w-80">
        নিশ্চিত করতে লিখুন: <b>{DELETE_ALL_CONFIRM}</b>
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
          disabled={pending || typed.normalize("NFC").trim() !== DELETE_ALL_CONFIRM}
        >
          {pending ? "মুছছে…" : "সব ডেটা মুছুন"}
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
