"use client";

// The PDFs asked for from this tab ("এখনকার তৈরি"). Kept in sessionStorage so a reload keeps
// them, while older ones live only in the full list. A tiny external store, read with
// useSyncExternalStore, so the server render and the first client render agree (both empty).

export type CurrentMade = {
  documentId: string;
  title: string;
  centerName: string;
  wardNo: number | null;
  voters: number | null;
  perPage: 4 | 6;
  at: number;
};

const KEY = "voteslip.current";
const MAX = 5;
const EMPTY: CurrentMade[] = [];

let cache: CurrentMade[] | null = null;
const listeners = new Set<() => void>();

function read(): CurrentMade[] {
  try {
    const v = JSON.parse(sessionStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? (v as CurrentMade[]) : EMPTY;
  } catch {
    return EMPTY;
  }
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
    cache = [item, ...current.get().filter((c) => c.documentId !== item.documentId)].slice(0, MAX);
    try {
      sessionStorage.setItem(KEY, JSON.stringify(cache));
    } catch {
      // storage full or blocked: still shown until the page is left
    }
    listeners.forEach((fn) => fn());
  },
};
