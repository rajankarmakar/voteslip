// Server-side pagination of the documents list.
import { beforeAll, describe, expect, test } from "bun:test";
import { uploadFile } from "../helpers/lists";

const ready = !!(process.env.TEST_DATABASE_URL && process.env.R2_BUCKET && process.env.R2_ENDPOINT);

describe.skipIf(!ready)("pagination", () => {
  const A = "user_paging_A";
  const B = "user_paging_B";
  const DOCS = 25;
  let docs: typeof import("@/lib/data/documents");
  const all = { q: "", page: 1 } as const;

  beforeAll(async () => {
    docs = await import("@/lib/data/documents");
    const acc = await import("@/lib/data/account");
    const up = await import("@/lib/uploads");
    for (const u of [A, B]) await acc.deleteAllUserData(u);
    // One gallery PDF, many lists made from it; created one by one so order is stable.
    const fileId = await uploadFile(A, new TextEncoder().encode("%PDF-1.4\n%%EOF\n"));
    for (let i = 1; i <= DOCS; i++) {
      await up.createList(A, { fileId, gender: i % 2 ? "male" : "female", fileName: `list-${String(i).padStart(2, "0")}.pdf` });
    }
  }, 60_000);

  test("documents: total, page sizes, last partial page, newest first", async () => {
    const p1 = await docs.listDocuments(A, all, 10);
    expect([p1.total, p1.page, p1.rows.length]).toEqual([DOCS, 1, 10]);
    expect(p1.rows[0].fileName).toBe("list-25.pdf");
    const p3 = await docs.listDocuments(A, { ...all, page: 3 }, 10);
    expect([p3.page, p3.rows.length]).toEqual([3, 5]);
    expect(p3.rows.at(-1)!.fileName).toBe("list-01.pdf");
    const custom = await docs.listDocuments(A, all, 7);
    expect(custom.rows.length).toBe(7);
    const everything = await docs.listDocuments(A, all, 100);
    expect(new Set(everything.rows.map((r) => r.fileName)).size).toBe(DOCS); // no gaps or repeats
  });

  test("documents: a page past the end shows the last page; filters change the total", async () => {
    const past = await docs.listDocuments(A, { ...all, page: 99 }, 10);
    expect([past.page, past.rows.length]).toEqual([3, 5]);
    const male = await docs.listDocuments(A, { ...all, gender: "male" }, 10);
    expect(male.total).toBe(13);
  });

  test("user B: empty page and zero total", async () => {
    expect(await docs.listDocuments(B, all, 10)).toEqual({ rows: [], total: 0, page: 1 });
  });
});
