// Document list + delete (spec §9 ডকুমেন্ট, §15 #2 and #16 for documents).
import { beforeAll, describe, expect, test } from "bun:test";
import { parseListFilters } from "@/lib/validation/documents";
import { uploadedList } from "../helpers/lists";

const ready = !!(process.env.TEST_DATABASE_URL && process.env.R2_BUCKET && process.env.R2_ENDPOINT);

describe.skipIf(!ready)("documents", () => {
  const A = "user_docs_A";
  const B = "user_docs_B";
  let docs: typeof import("@/lib/data/documents");
  let lists: typeof import("@/lib/data/lists");
  let r2: typeof import("@/lib/r2");
  let tenant: typeof import("@/lib/db/tenant");
  let s: typeof import("@/lib/db/schema");
  const pdf = new TextEncoder().encode("%PDF-1.4\n%%EOF\n");
  const list = (u: string, f: Record<string, string> = {}, page = 1, size = 20) =>
    lists.listSavedLists(u, { page, size }, parseListFilters(f));

  async function upload(user: string, { fileName, ...meta }: { wardNo: number; areaName: string; gender: "male" | "female"; fileName: string }) {
    return (await uploadedList(user, pdf, meta, fileName)).documentId;
  }

  let a1: string;
  beforeAll(async () => {
    docs = await import("@/lib/data/documents");
    lists = await import("@/lib/data/lists");
    r2 = await import("@/lib/r2");
    tenant = await import("@/lib/db/tenant");
    s = await import("@/lib/db/schema");
    for (const u of [A, B]) await tenant.withUser(u, (tx) => tx.delete(s.voterDocuments));

    a1 = await upload(A, { wardNo: 1, areaName: "তেতুইতলা", gender: "male", fileName: "193862_com_66_male.pdf" });
    await upload(A, { wardNo: 1, areaName: "তেতুইতলা", gender: "female", fileName: "193862_com_71_female.pdf" });
    await upload(A, { wardNo: 2, areaName: "নতুন বাজার", gender: "male", fileName: "100%_sure.pdf" });
    await upload(B, { wardNo: 1, areaName: "তেতুইতলা", gender: "male", fileName: "b_secret.pdf" });

    // two voters on a1 to check the count and the cascade
    await tenant.withUser(A, (tx) =>
      tx.insert(s.voters).values(
        [1, 2].map((i) => ({
          ownerId: A,
          documentId: a1,
          serialNo: i,
          readSerial: i,
          pageNo: 3,
          bbox: { x: 0, y: 0, w: 1, h: 1 },
        })),
      ),
    );
  });

  test("lists only own documents, newest first, with voter counts", async () => {
    const { rows } = await list(A);
    expect(rows.map((r) => r.fileName)).toEqual(["100%_sure.pdf", "193862_com_71_female.pdf", "193862_com_66_male.pdf"]);
    expect(rows.find((r) => r.id === a1)?.voterCount).toBe(2);
    expect((await list(B)).rows.map((r) => r.fileName)).toEqual(["b_secret.pdf"]);
  });

  test("filters by ward, gender and search", async () => {
    expect((await list(A, { ward: "2" })).rows.length).toBe(1);
    expect((await list(A, { ward: "1", gender: "female" })).rows.length).toBe(1);
    expect((await list(A, { q: "বাজার" })).rows.length).toBe(1);
    expect((await list(A, { q: "66_male" })).rows.length).toBe(1);
    expect((await list(A, { st: "done" })).rows.length).toBe(0); // no PDF made yet
    expect((await list(A, { q: "b_secret" })).rows.length).toBe(0); // B's file
  });

  test("LIKE wildcards in search are literal", async () => {
    expect((await list(A, { q: "%" })).rows.map((r) => r.fileName)).toEqual(["100%_sure.pdf"]);
    expect((await list(A, { q: "_" })).rows.length).toBe(3); // every file has an underscore
    expect((await list(A, { q: "0_s" })).rows.length).toBe(0); // "_" not a wildcard
  });

  test("ward list is the user's own", async () => {
    expect(await docs.listWards(A)).toEqual([1, 2]);
  });

  test("user B cannot delete user A's document (#2)", async () => {
    expect(await docs.deleteDocument(B, a1)).toBe(false);
    expect((await list(A)).rows.some((r) => r.id === a1)).toBe(true);
  });

  test("delete removes the row and its voters; the PDF stays in the gallery (#16)", async () => {
    const key = await tenant.withUser(A, async (tx) => {
      const { eq } = await import("drizzle-orm");
      const [r] = await tx
        .select({ k: s.files.r2Key })
        .from(s.voterDocuments)
        .innerJoin(s.files, eq(s.files.id, s.voterDocuments.fileId))
        .where(eq(s.voterDocuments.id, a1));
      return r.k;
    });
    expect(await r2.headObject(key)).not.toBeNull();

    expect(await docs.deleteDocument(A, a1)).toBe(true);

    expect(await r2.headObject(key)).not.toBeNull(); // cleanup removes it once nothing uses it
    expect((await list(A)).rows.some((r) => r.id === a1)).toBe(false);
    const { count, eq } = await import("drizzle-orm");
    const [v] = await tenant.withUser(A, (tx) => tx.select({ n: count() }).from(s.voters).where(eq(s.voters.documentId, a1)));
    expect(v.n).toBe(0);
    expect(await docs.deleteDocument(A, a1)).toBe(false); // second time: gone
  });

  test("file name is stored without path parts", async () => {
    const { fileUploadInitSchema, newListSchema } = await import("@/lib/validation/upload");
    const r = fileUploadInitSchema.parse({ kind: "pdf", contentType: "application/pdf", size: 1, fileName: "C:\\x\\..\\evil/../list.pdf" });
    expect(r.fileName).toBe("list.pdf");
    const l = newListSchema.parse({ fileId: crypto.randomUUID(), gender: "male", fileName: "../../list ২.pdf" });
    expect(l.fileName).toBe("list ২.pdf");
  });
});
