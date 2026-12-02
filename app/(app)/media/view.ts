"use client";

import { useSyncExternalStore } from "react";

// How the media page shows files (grid or list, and the grid's columns), remembered in this
// browser. The server always renders the default; the saved choice applies after hydration.

export type MediaView = { mode: "grid" | "list"; cols: 2 | 3 | 4 };

const KEY = "voteslip:media-view";
const DEFAULT: MediaView = { mode: "grid", cols: 4 };
const listeners = new Set<() => void>();
let cached: { raw: string | null; view: MediaView } | null = null;

function read(): MediaView {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(KEY);
  } catch {
    return DEFAULT;
  }
  if (cached && cached.raw === raw) return cached.view;
  let view = DEFAULT;
  try {
    const v = raw ? JSON.parse(raw) : null;
    if (v && (v.mode === "grid" || v.mode === "list") && [2, 3, 4].includes(v.cols)) view = { mode: v.mode, cols: v.cols };
  } catch {}
  cached = { raw, view };
  return view;
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  const onStorage = (e: StorageEvent) => e.key === KEY && fn();
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(fn);
    window.removeEventListener("storage", onStorage);
  };
}

export function setMediaView(patch: Partial<MediaView>) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...read(), ...patch }));
  } catch {}
  listeners.forEach((fn) => fn());
}

export function useMediaView(): MediaView {
  return useSyncExternalStore(subscribe, read, () => DEFAULT);
}
