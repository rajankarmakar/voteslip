import { describe, expect, test } from "bun:test";
import { clampPage, offsetOf, pageCount, pageWindow, parsePaging } from "@/lib/pagination";

describe("parsePaging", () => {
  test("valid values, Bangla digits, arrays", () => {
    expect(parsePaging({ page: "3", size: "50" })).toEqual({ page: 3, size: 50 });
    expect(parsePaging({ page: "২", size: "৩৫" })).toEqual({ page: 2, size: 35 });
    expect(parsePaging({ page: ["4", "9"], size: "10" })).toEqual({ page: 4, size: 10 });
  });
  test("bad values fall back; size capped at 500", () => {
    expect(parsePaging({})).toEqual({ page: 1, size: 20 });
    expect(parsePaging({}, 10)).toEqual({ page: 1, size: 10 });
    for (const bad of ["0", "-1", "1.5", "abc", "1e3", "", " ", "1;drop"]) {
      expect(parsePaging({ page: bad, size: bad })).toEqual({ page: 1, size: 20 });
    }
    expect(parsePaging({ size: "501" }).size).toBe(20);
    expect(parsePaging({ size: "500" }).size).toBe(500);
  });
});

test("pageCount / clampPage / offsetOf", () => {
  expect(pageCount(0, 20)).toBe(1);
  expect(pageCount(41, 20)).toBe(3);
  expect(clampPage({ page: 9, size: 20 }, 41)).toEqual({ page: 3, size: 20 });
  expect(clampPage({ page: 2, size: 20 }, 0)).toEqual({ page: 1, size: 20 });
  expect(offsetOf({ page: 3, size: 20 })).toBe(40);
});

test("pageWindow keeps first, last and neighbours with gaps", () => {
  expect(pageWindow(1, 1)).toEqual([1]);
  expect(pageWindow(1, 5)).toEqual([1, 2, 3, 4, 5]);
  expect(pageWindow(10, 20)).toEqual([1, null, 8, 9, 10, 11, 12, null, 20]);
  expect(pageWindow(20, 20)).toEqual([1, null, 18, 19, 20]);
  expect(pageWindow(4, 20)).toEqual([1, 2, 3, 4, 5, 6, null, 20]);
});
