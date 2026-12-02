"use client";

// The PDFs asked for from this tab ("এখনকার তৈরি"): the last MAX, for TTL_MS each. Kept in
// sessionStorage so a reload keeps them; older ones live only in the full list (তৈরি পিডিএফ).
// The user can also take one, or all, off the card (the PDFs themselves stay). A tiny external store, read with
// useSyncExternalStore, so the server render and the first client render agree (both empty).

export type CurrentMade = {
  documentId: string;
  /** As it was shown when made; `place` + `gender` rebuild it in today's language. */
  title: string;
  place?: string;
  gender?: "male" | "female";
  centerName: string;
  wardNo: number | null;
  voters: number | null;
  perPage: 4 | 6;
  at: number;
};

const KEY = "voteslip.current";
export const MAX = 3;
export const TTL_MS = 3 * 60 * 60 * 1000;
const EMPTY: CurrentMade[] = [];

let cache: CurrentMade[] | null = null;
const listeners = new Set<() => void>();

const fresh = (items: CurrentMade[], now = Date.now()) => items.filter((c) => typeof c.at === "number" && now - c.at < TTL_MS).slice(0, MAX);

function read(): CurrentMade[] {
  try {
    const v = JSON.parse(sessionStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? fresh(v as CurrentMade[]) : EMPTY;
  } catch {
    return EMPTY;
  }
}

function save(items: CurrentMade[]) {
  cache = items;
  try {
    sessionStorage.setItem(KEY, JSON.stringify(items));
  } catch {
    // storage full or blocked: still shown until the page is left
  }
  listeners.forEach((fn) => fn());
}

export const current = {
  subscribe(fn: () => void) {
    listeners.add(fn);
    return () => void listeners.delete(fn);
  },
  get(): CurrentMade[] {
    return (cache ??= read());
  },
  server(): CurrentMade[] {
    return EMPTY;
  },
  /** Newest first; asking again for the same list moves it to the top. */
  add(item: CurrentMade) {
    save(fresh([item, ...current.get().filter((c) => c.documentId !== item.documentId)]));
  },
  /** Take one off the card (its PDF stays in the full list). */
  remove(documentId: string) {
    save(current.get().filter((c) => c.documentId !== documentId));
  },
  clear() {
    save(EMPTY);
  },
  /** Drop items past their time; called every minute while the card is open. */
  prune() {
    const items = current.get();
    const kept = fresh(items);
    if (kept.length !== items.length) save(kept);
  },
};
