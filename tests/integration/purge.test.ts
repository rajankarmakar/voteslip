// Delete-all-data, Clerk user.deleted webhook, retention purge cron
// (spec §7, §8; §15 #11 bad webhook signature, #16 rows and R2 objects gone).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHmac, randomBytes } from "node:crypto";
import postgres from "postgres";
import { uploadFile, uploadedList } from "../helpers/lists";

const ready = !!(process.env.TEST_DATABASE_URL && process.env.TEST_DATABASE_URL_MIGRATE && process.env.R2_BUCKET && process.env.R2_ENDPOINT);

describe.skipIf(!ready)("delete all data, webhook, purge", () => {
  const A = "user_purge_A";
  const B = "user_purge_B";
  let up: typeof import("@/lib/uploads");
  let r2: typeof import("@/lib/r2");
  let tenant: typeof import("@/lib/db/tenant");
  let s: typeof import("@/lib/db/schema");
  let owner: postgres.Sql;
  // Distinct bytes per file: the gallery stores equal bytes once.
  let n = 0;
  const pdf = () => new TextEncoder().encode(`%PDF-1.4\n%${Date.now()}-${n++}\n%%EOF\n`);
  const jpeg = () => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Array(40).fill(n++ % 250), 0xff, 0xd9]);
  const daysAgo = (d: number) => new Date(Date.now() - d * 86_400_000);

  /** A list `ageDays` old, on its own PDF last used then too. */
  async function doc(user: string, ageDays = 0) {
    const { documentId, fileId } = await uploadedList(user, pdf());
    await age(user, documentId, fileId, ageDays);
    return { id: documentId, fileId, key: await keyOf(fileId) };
  }

  async function age(user: string, documentId: string | null, fileId: string | null, ageDays: number) {
    const { eq } = await import("drizzle-orm");
    await tenant.withUser(user, async (tx) => {
      if (documentId) await tx.update(s.voterDocuments).set({ createdAt: daysAgo(ageDays) }).where(eq(s.voterDocuments.id, documentId));
      if (fileId) await tx.update(s.files).set({ lastUsedAt: daysAgo(ageDays) }).where(eq(s.files.id, fileId));
    });
  }

  const keyOf = async (fileId: string) => (await owner`select r2_key from files where id = ${fileId}`)[0].r2_key as string;

  /** A file uploaded but never completed, `ageMinutes` old. */
  async function pendingFile(user: string, ageMinutes: number) {
    const bytes = pdf();
    const init = await up.createFileUpload(user, { kind: "pdf", contentType: "application/pdf", size: bytes.length });
    if (init.reused) throw new Error("unexpected reuse");
    await fetch(init.uploadUrl, { method: "PUT", body: new Blob([bytes as BlobPart]), headers: init.headers });
    await owner`update files set created_at = now() - make_interval(mins => ${ageMinutes}) where id = ${init.fileId}`;
    return { fileId: init.fileId, key: await keyOf(init.fileId) };
  }

  const counts = (user: string) =>
    tenant.withUser(user, async (tx) => ({
      documents: (await tx.select().from(s.voterDocuments)).length,
      voters: (await tx.select().from(s.voters)).length,
      settings: (await tx.select().from(s.userSettings)).length,
      files: (await tx.select().from(s.files)).length,
    }));

  const objectsUnder = async (prefix: string) => {
    const { S3Client, ListObjectsV2Command } = await import("@aws-sdk/client-s3");
    const c = new S3Client({
      region: "auto", endpoint: process.env.R2_ENDPOINT, forcePathStyle: true,
      credentials: { accessKeyId: process.env.R2_ACCESS_KEY_ID!, secretAccessKey: process.env.R2_SECRET_ACCESS_KEY! },
    });
    const r = await c.send(new ListObjectsV2Command({ Bucket: process.env.R2_BUCKET, Prefix: prefix }));
    return r.KeyCount ?? 0;
  };

  /** A filled-in tenant: list + voters, settings. */
  async function populate(user: string) {
    const ocr = await import("@/lib/data/ocr");
    const v = await import("@/lib/validation/ocr");
    const settings = await import("@/lib/data/settings");
    const { DEFAULT_SETTINGS } = await import("@/lib/validation/settings");
    const d = await doc(user);
    await ocr.startProcessing(user, d.id, false);
    const voters = [1, 2].map((serialNo) => ({
      serialNo, readSerial: serialNo, bbox: { x: 0.1, y: 0.1, w: 0.3, h: 0.1 },
    }));
    await ocr.saveOcrPage(user, v.saveOcrPageSchema.parse({ documentId: d.id, pageNo: 1, voters }));
    await ocr.finishProcessing(user, { documentId: d.id, pageCount: 1, expectedCount: 2, suspiciousPages: [] });
    await tenant.withUser(user, (tx) => settings.upsertSettings(tx, user, DEFAULT_SETTINGS));
  }

  const reset = async () => {
    const acc = await import("@/lib/data/account");
    for (const u of [A, B]) await acc.deleteAllUserData(u);
  };

  beforeAll(async () => {
    up = await import("@/lib/uploads");
    r2 = await import("@/lib/r2");
    tenant = await import("@/lib/db/tenant");
    s = await import("@/lib/db/schema");
    owner = postgres(process.env.TEST_DATABASE_URL_MIGRATE!, { max: 1, onnotice: () => {} });
  });
  afterAll(async () => owner?.end());

  describe("delete all my data", () => {
    test("removes every row and every stored object of that user only (#16)", async () => {
      await reset();
      await populate(A);
      await populate(B);
      const full = { documents: 1, voters: 2, settings: 1, files: 1 };
      expect(await counts(A)).toEqual(full);
      expect(await objectsUnder(`u/${A}/`)).toBe(1); // the pdf

      const acc = await import("@/lib/data/account");
      await acc.deleteAllUserData(A);
      expect(await counts(A)).toEqual({ documents: 0, voters: 0, settings: 0, files: 0 });
      expect(await objectsUnder(`u/${A}/`)).toBe(0);
      expect(await counts(B)).toEqual(full);
      expect(await objectsUnder(`u/${B}/`)).toBe(1);

      await acc.deleteAllUserData(A); // idempotent (webhook retries)
      await expect(acc.deleteAllUserData("../etc")).rejects.toThrow();
    });
  });

  describe("Clerk webhook", () => {
    const secretBytes = randomBytes(24);
    process.env.CLERK_WEBHOOK_SIGNING_SECRET = `whsec_${secretBytes.toString("base64")}`;

    async function send(payload: unknown, opts: { badSig?: boolean } = {}) {
      const { NextRequest } = await import("next/server");
      const { POST } = await import("@/app/api/webhooks/clerk/route");
      const body = JSON.stringify(payload);
      const id = `msg_${randomBytes(8).toString("hex")}`;
      const ts = Math.floor(Date.now() / 1000).toString();
      const key = opts.badSig ? randomBytes(24) : secretBytes;
      const sig = createHmac("sha256", key).update(`${id}.${ts}.${body}`).digest("base64");
      const req = new NextRequest("http://localhost/api/webhooks/clerk", {
        method: "POST",
        body,
        headers: { "content-type": "application/json", "svix-id": id, "svix-timestamp": ts, "svix-signature": `v1,${sig}`, "x-forwarded-for": "203.0.113.7" },
      });
      return POST(req);
    }

    test("bad signature → 400, nothing changes (#11)", async () => {
      await reset();
      await populate(A);
      const res = await send({ type: "user.deleted", data: { id: A, deleted: true }, object: "event" }, { badSig: true });
      expect(res.status).toBe(400);
      expect((await counts(A)).documents).toBe(1);
      expect(await objectsUnder(`u/${A}/`)).toBe(1);
    });

    test("other events are acknowledged and ignored", async () => {
      const res = await send({ type: "user.updated", data: { id: A }, object: "event" });
      expect(res.status).toBe(200);
      expect((await counts(A)).documents).toBe(1);
    });

    test("signed user.deleted removes that user's rows and objects (#16)", async () => {
      const res = await send({ type: "user.deleted", data: { id: A, deleted: true, object: "user" }, object: "event" });
      expect(res.status).toBe(200);
      expect(await counts(A)).toMatchObject({ documents: 0, voters: 0, settings: 0, files: 0 });
      expect(await objectsUnder(`u/${A}/`)).toBe(0);
    });

    test("malformed user id in a signed event → 400", async () => {
      expect((await send({ type: "user.deleted", data: { id: "../../x" }, object: "event" })).status).toBe(400);
    });
  });

  describe("retention purge", () => {
    test("deletes only what policy says is due; storage objects too", async () => {
      await reset();
      const settings = await import("@/lib/data/settings");
      const { DEFAULT_SETTINGS } = await import("@/lib/validation/settings");
      await tenant.withUser(A, (tx) => settings.upsertSettings(tx, A, { ...DEFAULT_SETTINGS, retentionDays: 30 }));

      const aOld = await doc(A, 31); // past A's 30 days → list and (then unused) PDF purged
      const aKeep = await doc(A, 29);
      // An old PDF still used by a kept list stays.
      const aShared = await doc(A, 29);
      await age(A, null, aShared.fileId, 31);
      // Gallery files no list uses: kept while used within the retention period.
      const aUnusedOld = await uploadFile(A, pdf());
      await age(A, null, aUnusedOld, 31);
      const aUnusedNew = await uploadFile(A, pdf());
      await age(A, null, aUnusedNew, 10);
      const aPendingOld = await pendingFile(A, 90); // abandoned upload → purge
      const aPendingNew = await pendingFile(A, 10);
      const bOld = await doc(B, 91); // B has no settings: default 90 → purge
      const bKeep = await doc(B, 89);

      // Posters: the due list's image goes once nothing uses it, the kept list's stays.
      const aOldPoster = await uploadFile(A, jpeg(), "image");
      const aKeepPoster = await uploadFile(A, jpeg(), "image");
      await up.setListPoster(A, aOld.id, aOldPoster);
      await up.setListPoster(A, aKeep.id, aKeepPoster);
      await age(A, null, aOldPoster, 31);
      await age(A, null, aKeepPoster, 31);
      const posterKeys = { old: await keyOf(aOldPoster), keep: await keyOf(aKeepPoster) };

      const { purgeExpired } = await import("@/lib/purge");
      // Global job: stale rows left by earlier test runs may be purged too.
      const first = await purgeExpired();
      expect(first.documents).toBeGreaterThanOrEqual(2);
      expect(first.files).toBeGreaterThanOrEqual(5);

      const ids = async (u: string) => (await tenant.withUser(u, (tx) => tx.select({ id: s.voterDocuments.id }).from(s.voterDocuments))).map((r) => r.id).sort();
      expect(await ids(A)).toEqual([aKeep.id, aShared.id].sort());
      expect(await ids(B)).toEqual([bKeep.id]);
      const fileIds = async (u: string) => (await tenant.withUser(u, (tx) => tx.select({ id: s.files.id }).from(s.files))).map((r) => r.id).sort();
      expect(await fileIds(A)).toEqual([aKeep.fileId, aShared.fileId, aUnusedNew, aPendingNew.fileId, aKeepPoster].sort());
      expect(await fileIds(B)).toEqual([bKeep.fileId]);
      for (const k of [aOld.key, posterKeys.old, aPendingOld.key, bOld.key]) expect(await r2.headObject(k)).toBeNull();
      for (const k of [aKeep.key, aShared.key, posterKeys.keep, aPendingNew.key, bKeep.key]) expect(await r2.headObject(k)).not.toBeNull();

      expect(await purgeExpired()).toEqual({ documents: 0, files: 0 }); // nothing left due
    });

    test("app_user can call the purge entry points but not the helper, and sees nothing not due", async () => {
      const app = postgres(process.env.TEST_DATABASE_URL!, { max: 1, onnotice: () => {} });
      const error = async (q: () => Promise<unknown>) => {
        try {
          await q();
          return null;
        } catch (e) {
          return (e as Error).message;
        }
      };
      try {
        expect(await error(() => app`select purge_is_due(d) from voter_documents d`)).toMatch(/permission denied/);
        expect(await error(() => app`select file_is_due(f) from files f`)).toMatch(/permission denied/);
        // Fresh, not-due rows exist (B's 89-day list) but purge_due never returns them.
        expect((await app`select * from purge_due(1000)`).length).toBe(0);
        expect(await error(() => app`select * from voter_documents`)).toBeNull(); // RLS: 0 rows, no error
        expect((await app`select count(*)::int as n from voter_documents`)[0].n).toBe(0);
      } finally {
        await app.end();
      }
    });
  });

  describe("cron route", () => {
    const get = async (auth?: string) => {
      const { GET } = await import("@/app/api/cron/purge/route");
      return GET(new Request("http://localhost/api/cron/purge", { headers: auth ? { authorization: auth } : {} }));
    };
    test("requires the exact CRON_SECRET bearer token", async () => {
      const prev = process.env.CRON_SECRET;
      process.env.CRON_SECRET = "s".repeat(32);
      try {
        expect((await get()).status).toBe(401);
        expect((await get(`Bearer ${"x".repeat(32)}`)).status).toBe(401);
        expect((await get(`Bearer ${"s".repeat(31)}`)).status).toBe(401);
        const ok = await get(`Bearer ${"s".repeat(32)}`);
        expect(ok.status).toBe(200);
        expect(await ok.json()).toMatchObject({ documents: 0, files: 0 }); // plus the plan job's reminders and expired
        delete process.env.CRON_SECRET;
        expect((await get("Bearer ")).status).toBe(401); // unset secret never matches
      } finally {
        process.env.CRON_SECRET = prev;
      }
    });
  });
});
