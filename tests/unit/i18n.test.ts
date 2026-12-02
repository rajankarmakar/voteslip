import { expect, test } from "bun:test";
import { digitsFor, makeT } from "@/lib/i18n";
import { confirmsDeleteAll } from "@/lib/validation/settings";

const BANGLA = /[ঀ-৿]/;

/** Every leaf, called with sample arguments when it is a phrase function. */
function leaves(o: unknown, path = ""): [string, string][] {
  if (typeof o === "string") return [[path, o]];
  if (typeof o === "function") return [[path, String(o(1, 2, 3, 4))]];
  return Object.entries(o as Record<string, unknown>).flatMap(([k, v]) => leaves(v, path ? `${path}.${k}` : k));
}

test("English has exactly the Bangla keys, and no Bangla text", () => {
  const bn = leaves(makeT("bn", "bn"));
  const en = leaves(makeT("en", "en"));
  expect(en.map(([k]) => k)).toEqual(bn.map(([k]) => k));
  const stray = en.filter(([, v]) => BANGLA.test(v));
  expect(stray).toEqual([]);
});

test("numbers follow the digit style; English always uses 0–9", () => {
  expect(makeT("bn", "bn").current.minutesAgo(12)).toBe("১২ মিনিট আগে");
  expect(makeT("bn", "en").current.minutesAgo(12)).toBe("12 মিনিট আগে");
  expect(makeT("en", "en").current.minutesAgo(1)).toBe("1 minute ago");
  expect(makeT("en", "en").media.dragging(3, 2, 1)).toBe("3 files · 2 PDFs, 1 picture");
  expect(digitsFor("en", "bn")).toBe("en");
  expect(digitsFor("bn", "bn")).toBe("bn");
});

test("delete-all confirm word: either language", () => {
  expect(confirmsDeleteAll(" সব মুছুন ")).toBe(true);
  expect(confirmsDeleteAll("Delete  All")).toBe(true);
  expect(confirmsDeleteAll("delete")).toBe(false);
  expect(confirmsDeleteAll("")).toBe(false);
});
