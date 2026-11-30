// Poster JPG export: sizes, custom width parsing, file names (lib/poster/jpg.ts).
import { describe, expect, test } from "bun:test";
import { heightFor, JPG_PRESETS, jpgFileName, parseCustomWidth } from "@/lib/poster/jpg";

describe("JPG sizes", () => {
  test("presets are 1×, 2×, 3× of the poster; height keeps the 1125:996 shape", () => {
    expect(JPG_PRESETS.map((p) => [p.width, heightFor(p.width)])).toEqual([
      [1125, 996],
      [2250, 1992],
      [3375, 2988],
    ]);
    expect(heightFor(1500)).toBe(1328);
    expect(heightFor(8000)).toBe(7083);
  });

  test("custom width: whole pixels 300–8000, Bangla digits accepted", () => {
    expect(parseCustomWidth("1500")).toBe(1500);
    expect(parseCustomWidth(" ২২৫০ ")).toBe(2250);
    expect(parseCustomWidth("300")).toBe(300);
    expect(parseCustomWidth("8000")).toBe(8000);
    for (const bad of ["", "299", "8001", "12.5", "1e3", "-500", "abc", "১২৩৪৫৬"]) expect(parseCustomWidth(bad)).toBeNull();
  });

  test("file name: format name kept (Bangla ok), unsafe characters removed, size appended", () => {
    expect(jpgFileName("ইউপি নির্বাচন ২০২৭", 2250)).toBe("poster-ইউপি-নির্বাচন-২০২৭-2250x1992.jpg");
    expect(jpgFileName('a/b\\c:*?"<>|d', 1125)).toBe("poster-a-b-c-d-1125x996.jpg");
    expect(jpgFileName(null, 1125)).toBe("poster-1125x996.jpg");
    expect(jpgFileName("../../etc/passwd", 1125)).not.toContain("/");
  });
});
