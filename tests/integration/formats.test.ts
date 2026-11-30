// Slip formats (= poster texts) against the test DB (spec §15 #2, #8).
import { beforeAll, describe, expect, test } from "bun:test";
import { DEFAULT_POSTER_TEXTS } from "@/lib/poster/fields";

describe.skipIf(!process.env.TEST_DATABASE_URL)("slip formats", () => {
  const A = "user_fmt_A";
  const B = "user_fmt_B";
  let f: typeof import("@/lib/data/formats");
  const XSS = "<img src=x onerror=alert(1)>";
  const empty = { line1: null, line2: null, postTitle: null, candidacy: null, slogan: null, symbolLeft: null, symbolRight: null, badge: null, callToAction: null, footer: null, imageColor: "bw" as const };

  beforeAll(async () => {
    f = await import("@/lib/data/formats");
    const tenant = await import("@/lib/db/tenant");
    const s = await import("@/lib/db/schema");
    for (const u of [A, B]) await tenant.withUser(u, (tx) => tx.delete(s.slipFormats));
  });

  test("create with the poster's default texts, read back, update (done-when: saved)", async () => {
    const id = (await f.saveFormat(A, { ...DEFAULT_POSTER_TEXTS, name: "ইউপি ২০২৭", imageColor: "color" as const, isActive: true }))!;
    const got = (await f.getFormat(A, id))!;
    expect(got).toMatchObject({ name: "ইউপি ২০২৭", isActive: true, imageColor: "color", ...DEFAULT_POSTER_TEXTS });
    expect(got.slogan).toBe("মাদক,\nসন্ত্রাস, চাঁদাবাজ ও\nসন্ত্রাস মুক্ত সমাজ গড়তে"); // line breaks kept

    expect(await f.saveFormat(A, { ...empty, id, name: "নতুন", postTitle: "মেম্বার", callToAction: XSS, isActive: false })).toBe(id);
    expect(await f.getFormat(A, id)).toMatchObject({ name: "নতুন", line1: null, postTitle: "মেম্বার", callToAction: XSS, isActive: false });
  });

  test("activeOnly lists only active formats", async () => {
    const on = (await f.saveFormat(A, { ...empty, name: "on", isActive: true }))!;
    const off = (await f.saveFormat(A, { ...empty, name: "off", isActive: false }))!;
    const ids = (await f.listFormats(A, true)).map((x) => x.id);
    expect(ids).toContain(on);
    expect(ids).not.toContain(off);
    expect((await f.listFormats(A)).map((x) => x.id)).toContain(off);
  });

  test("user B cannot see, edit or delete A's format (#2)", async () => {
    const id = (await f.saveFormat(A, { ...empty, name: "A's", isActive: true }))!;
    expect(await f.getFormat(B, id)).toBeUndefined();
    expect(await f.listFormats(B)).toEqual([]);
    expect(await f.saveFormat(B, { ...empty, id, name: "hacked", isActive: true })).toBeNull();
    expect(await f.deleteFormat(B, id)).toBe(false);
    expect((await f.getFormat(A, id))!.name).toBe("A's");
  });

  test("delete", async () => {
    const id = (await f.saveFormat(A, { ...empty, name: "gone", isActive: true }))!;
    expect(await f.deleteFormat(A, id)).toBe(true);
    expect(await f.getFormat(A, id)).toBeUndefined();
    expect(await f.deleteFormat(A, id)).toBe(false);
  });
});
