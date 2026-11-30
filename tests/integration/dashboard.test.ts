// Dashboard counts come only from the user's own data (spec §9).
import { beforeAll, describe, expect, test } from "bun:test";

describe.skipIf(!process.env.TEST_DATABASE_URL)("dashboard counts", () => {
  const A = "user_dash_A";
  const B = "user_dash_B";
  let getDashboard: typeof import("@/lib/data/dashboard").getDashboard;

  beforeAll(async () => {
    ({ getDashboard } = await import("@/lib/data/dashboard"));
    const { withUser } = await import("@/lib/db/tenant");
    const s = await import("@/lib/db/schema");

    const seed = async (user: string, docs: number, votersPerDoc: number, flagged: number, exported: number) =>
      withUser(user, async (tx) => {
        await tx.delete(s.voterDocuments);
        await tx.delete(s.candidates);
        await tx.delete(s.exportLog).catch(() => {});
        for (let d = 0; d < docs; d++) {
          const [doc] = await tx
            .insert(s.voterDocuments)
            .values({
              ownerId: user,
              gender: "male",
              wardNo: d + 1,
              areaName: `area ${d}`,
              r2Key: `u/${user}/pdf/${crypto.randomUUID()}`,
              sizeBytes: 1000,
              status: "ocr_done",
            })
            .returning({ id: s.voterDocuments.id });
          for (let i = 1; i <= votersPerDoc; i++) {
            await tx.insert(s.voters).values({
              ownerId: user,
              documentId: doc.id,
              serialNo: i,
              name: "নাম",
              voterNo: "1234567890123",
              pageNo: 3,
              bbox: { x: 0, y: 0, w: 1, h: 1 },
              needsReview: d === 0 && i <= flagged,
            });
          }
        }
        if (exported) {
          await tx.insert(s.exportLog).values({ ownerId: user, filters: {}, layout: "four_per_page", voterCount: exported });
        }
      });

    await seed(A, 2, 3, 2, 4);
    await seed(B, 1, 10, 5, 0);
  });

  test("user A sees only own totals", async () => {
    const a = await getDashboard(A);
    expect([a.documents, a.voters, a.needsReview, a.slipsPrinted]).toEqual([2, 6, 2, 4]);
    expect(a.recent.length).toBe(2);
    expect(a.recent.every((d) => d.voterCount === 3)).toBe(true);
  });

  test("user B sees only own totals", async () => {
    const b = await getDashboard(B);
    expect([b.documents, b.voters, b.needsReview, b.slipsPrinted]).toEqual([1, 10, 5, 0]);
  });

  test("a user with no data sees zeros", async () => {
    const z = await getDashboard("user_dash_empty");
    expect([z.documents, z.voters, z.needsReview, z.slipsPrinted, z.recent.length]).toEqual([0, 0, 0, 0, 0]);
  });
});
