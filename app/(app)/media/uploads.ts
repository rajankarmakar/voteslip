"use client";

import { useSyncExternalStore } from "react";
import { uploadToGallery, type UploadProblem } from "../home/upload";

// The media page's upload queue: files from the "আপলোড করুন" button or dropped on the page go
// into the gallery one at a time (no list is made). The button and the drop zone both feed it;
// the page shows its progress strip and reloads the file list as each file lands.

export type UploadItem = {
  id: number;
  name: string;
  status: "waiting" | "uploading" | "done" | "reused" | "failed" | "cancelled";
  pct: number;
  problem?: UploadProblem;
};

export type UploadState = { items: UploadItem[]; busy: boolean; /** Bumped when a file lands. */ landed: number };

let state: UploadState = { items: [], busy: false, landed: 0 };
let nextId = 1;
let abort: AbortController | null = null;
const listeners = new Set<() => void>();

function set(patch: Partial<UploadState>) {
  state = { ...state, ...patch };
  listeners.forEach((fn) => fn());
}
function update(id: number, patch: Partial<UploadItem>) {
  set({ items: state.items.map((x) => (x.id === id ? { ...x, ...patch } : x)) });
}

const files = new Map<number, File>();

async function run() {
  if (state.busy) return;
  set({ busy: true });
  abort = new AbortController();
  for (;;) {
    const next = state.items.find((x) => x.status === "waiting");
    if (!next || abort.signal.aborted) break;
    const file = files.get(next.id)!;
    update(next.id, { status: "uploading", pct: 0 });
    try {
      const r = await uploadToGallery(file, (pct) => update(next.id, { pct }), abort.signal);
      if (r.ok) {
        update(next.id, { status: r.reused ? "reused" : "done", pct: 100 });
        set({ landed: state.landed + 1 });
      } else update(next.id, { status: "failed", problem: r.problem });
    } catch {
      update(next.id, { status: "cancelled" });
    }
    files.delete(next.id);
  }
  abort = null;
  set({ busy: false });
}

/** Add files to the queue and start it (a finished batch's summary is cleared first). */
export function queueUploads(list: FileList | File[]) {
  const picked = Array.from(list);
  if (picked.length === 0) return;
  const kept = state.busy ? state.items : [];
  const added = picked.map((f) => {
    const id = nextId++;
    files.set(id, f);
    return { id, name: f.name, status: "waiting" as const, pct: 0 };
  });
  set({ items: [...kept, ...added] });
  void run();
}

/** Stop: the file being sent is aborted and the rest are dropped. */
export function cancelUploads() {
  abort?.abort();
  for (const x of state.items) if (x.status === "waiting") files.delete(x.id);
  set({ items: state.items.map((x) => (x.status === "waiting" ? { ...x, status: "cancelled" } : x)) });
}

/** Hide the summary of a finished batch. */
export function clearUploads() {
  if (!state.busy) set({ items: [] });
}

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
const SERVER: UploadState = { items: [], busy: false, landed: 0 };

export function useUploads(): UploadState {
  return useSyncExternalStore(subscribe, () => state, () => SERVER);
}
