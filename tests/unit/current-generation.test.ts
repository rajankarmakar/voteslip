import { beforeAll, expect, test } from "bun:test";

// "এখনকার তৈরি" store: the last 3, for 3 hours, removable. sessionStorage is faked.
const mem = new Map<string, string>();
beforeAll(() => {
  (globalThis as { sessionStorage?: unknown }).sessionStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, v),
  };
});

const item = (id: string, at = Date.now()) => ({ documentId: id, title: id, centerName: "", wardNo: null, voters: null, perPage: 6 as const, at });

test("keeps the newest 3, re-asking moves one to the top; remove and clear", async () => {
  const { current } = await import("@/app/(app)/home/current");
  for (const id of ["a", "b", "c", "d"]) current.add(item(id));
  expect(current.get().map((c) => c.documentId)).toEqual(["d", "c", "b"]);
  current.add(item("b"));
  expect(current.get().map((c) => c.documentId)).toEqual(["b", "d", "c"]);
  current.remove("d");
  expect(current.get().map((c) => c.documentId)).toEqual(["b", "c"]);
  expect(JSON.parse(mem.get("voteslip.current")!).length).toBe(2); // a reload sees the same
  current.clear();
  expect(current.get()).toEqual([]);
});

test("items older than 3 hours drop off", async () => {
  const { current, TTL_MS } = await import("@/app/(app)/home/current");
  current.add(item("old", Date.now() - TTL_MS - 1));
  expect(current.get()).toEqual([]); // never kept
  current.add(item("new"));
  const snap = current.get();
  current.prune();
  expect(current.get()).toBe(snap); // nothing expired: same snapshot, no re-render
});
