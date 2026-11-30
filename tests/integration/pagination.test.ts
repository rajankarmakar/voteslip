// Server-side pagination: documents list, dashboard recent uploads, previous exports.
import { beforeAll, describe, expect, test } from "bun:test";

const ready = !!(process.env.TEST_DATABASE_URL && process.env.R2_BUCKET && process.env.R2_ENDPOINT);

describe.skipIf(!ready)("pagination", () => {
  const A = "user_paging_A";
  const B = "user_paging_B";
  const DOCS = 25;
  const EXPORTS = 23;
  let docs: typeof import("@/lib/data/documents");
  let dash: typeof import("@/lib/data/dashboard");
  let ex: typeof import("@/lib/data/export");
  const all = { q: "", page: 1 } as const;

  beforeAll(async () => {
    docs = await import("@/lib/data/documents");
    dash = await import("@/lib/data/dashboard");
    ex = await import("@/lib/data/export");
    const acc = await import("@/lib/data/account");
    const up = await import("@/lib/uploads");
    const tenant = await import("@/lib/db/tenant");
    const s = await import("@/lib/db/schema");
    for (const u of [A, B]) await acc.deleteAllUserData(u);
    // Pending lists are enough for listing (no storage PUT needed); created one by one so order is stable.
    for (let i = 1; i <= DOCS; i++) {
      await up.createPdfUpload(A, { contentType: "application/pdf", size: 10, gender: i % 2 ? "male" : "female", fileName: `list-${String(i).padStart(2, "0")}.pdf` });
    }
    await tenant.withUser(A, (tx) =>
      tx.insert(s.exportLog).values(
        Array.from({ length: EXPORTS }, (_, i) => ({
          ownerId: A,
          layout: "four_per_page",
          voterCount: i + 1,
          filters: { ward: null, area: null, gender: "all", includeReview: false, candidateId: null, formatId: null },
          createdAt: new Date(Date.now() - (EXPORTS - i) * 1000),
        })),
      ),
    );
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

  test("dashboard recent uploads page through every list", async () => {
    const d1 = await dash.getDashboard(A, { page: 1, size: 10 });
    expect([d1.documents, d1.recentPage, d1.recent.length]).toEqual([DOCS, 1, 10]);
    const d3 = await dash.getDashboard(A, { page: 3, size: 10 });
    expect(d3.recent.length).toBe(5);
    expect((await dash.getDashboard(A, { page: 50, size: 20 })).recentPage).toBe(2);
  });

  test("previous exports: all of them, page by page, newest first", async () => {
    const e1 = await ex.listExports(A, { page: 1, size: 20 });
    expect([e1.total, e1.rows.length]).toEqual([EXPORTS, 20]);
    expect(e1.rows[0].voterCount).toBe(EXPORTS); // newest
    const e2 = await ex.listExports(A, { page: 2, size: 20 });
    expect(e2.rows.map((r) => r.voterCount)).toEqual([3, 2, 1]);
    expect((await ex.listExports(A, { page: 9, size: 50 })).page).toBe(1);
  });

  test("user B: empty pages and zero totals", async () => {
    expect(await docs.listDocuments(B, all, 10)).toEqual({ rows: [], total: 0, page: 1 });
    expect(await ex.listExports(B, { page: 2, size: 10 })).toEqual({ rows: [], total: 0, page: 1 });
    expect((await dash.getDashboard(B, { page: 3, size: 10 })).recent).toEqual([]);
  });
});
