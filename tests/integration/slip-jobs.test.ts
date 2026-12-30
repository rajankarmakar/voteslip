// PR 7: slip PDF jobs, workers and download (migration 0014, lib/data/slips, lib/slips/worker).
import { beforeAll, describe, expect, test } from "bun:test";
import { PDFDocument } from "pdf-lib";
import { syntheticVoterList } from "../helpers/synthetic-list";
import { parseListFilters } from "@/lib/validation/documents";
import { uploadFile, uploadedList } from "../helpers/lists";
import { givePaidPlan } from "../helpers/plan";

const ready = !!(process.env.TEST_DATABASE_URL && process.env.R2_BUCKET && process.env.R2_ENDPOINT);

describe.skipIf(!ready)("slip jobs, workers, download", () => {
  const A = "user_slipjob_A";
  const B = "user_slipjob_B";
  let up: typeof import("@/lib/uploads");
  let slips: typeof import("@/lib/data/slips");
  let worker: typeof import("@/lib/slips/worker");
  let lists: typeof import("@/lib/data/lists");
  let r2: typeof import("@/lib/r2");
  let tenant: typeof import("@/lib/db/tenant");
  let s: typeof import("@/lib/db/schema");
  let drizzle: typeof import("drizzle-orm");

  const details = {
    centerName: "কেন্দ্র",
    areaName: "এলাকা",
    wardNo: 3,
    slipLine1: "প্রথম লাইন",
    slipLine2: "দ্বিতীয় লাইন",
    slipFooter: "নিচের লাইন",
    perPage: 6 as const,
  };

  /** A scanned, checked list of `count` synthetic voters (made-up boxes, no personal data). */
  async function scannedList(user: string, count: number) {
    const list = await syntheticVoterList(count);
    const { documentId: id } = await uploadedList(user, list.pdf);
    // Same synthetic bytes as an earlier list: the gallery copied its checked boxes already.
    if (!(await lists.scanState(user, id))) await tenant.withUser(user, async (tx) => {
      for (let i = 0; i < list.voters.length; i += 1000) {
        await tx.insert(s.voters).values(
          list.voters.slice(i, i + 1000).map((v, k) => ({
            ownerId: user,
            documentId: id,
            serialNo: i + k + 1,
            readSerial: i + k + 1,
            pageNo: v.pageNo,
            bbox: v.bbox,
          })),
        );
      }
      await tx.update(s.voterDocuments).set({ status: "ocr_done" }).where(drizzle.eq(s.voterDocuments.id, id));
    });
    await lists.updateListDetails(user, id, details);
    return id;
  }

  /** Run workers until the queue is empty. */
  async function drain() {
    const seen: string[] = [];
    for (let i = 0; i < 20; i++) {
      const r = await worker.runOnePart();
      if (r === "idle") return seen;
      seen.push(r);
    }
    throw new Error("queue did not drain");
  }

  const sourceKey = async (user: string, documentId: string) => {
    const [r] = await tenant.withUser(user, (tx) =>
      tx
        .select({ key: s.files.r2Key })
        .from(s.voterDocuments)
        .innerJoin(s.files, drizzle.eq(s.files.id, s.voterDocuments.fileId))
        .where(drizzle.eq(s.voterDocuments.id, documentId)),
    );
    return r.key;
  };

  const jobRow = async (user: string, documentId: string) => {
    const [j] = await tenant.withUser(user, (tx) =>
      tx.select().from(s.slipJobs).where(drizzle.eq(s.slipJobs.documentId, documentId)),
    );
    return j;
  };

  beforeAll(async () => {
    process.env.APP_ORIGIN ??= "https://voteslip.test";
    up = await import("@/lib/uploads");
    slips = await import("@/lib/data/slips");
    worker = await import("@/lib/slips/worker");
    lists = await import("@/lib/data/lists");
    r2 = await import("@/lib/r2");
    tenant = await import("@/lib/db/tenant");
    s = await import("@/lib/db/schema");
    drizzle = await import("drizzle-orm");
    const acc = await import("@/lib/data/account");
    for (const u of [A, B]) await acc.deleteAllUserData(u);
    await givePaidPlan(A, B); // many PDFs: past the free limit (tests/integration/pdf-limit.test.ts)
    await drain(); // nothing of another run may be left in the shared queue
  });

  test("ask → a worker makes the PDF → download; asking again reuses it", async () => {
    const id = await scannedList(A, 40);
    expect(await slips.getSlipJob(A, id)).toEqual({ state: "none" });
    expect(await slips.slipDownloads(A, id)).toBeNull();

    const first = await slips.requestSlips(A, id);
    expect(first).toMatchObject({ state: "queued", total: 40, parts: 1, done: 0 });
    const job = await jobRow(A, id);
    expect(job.spec.qrUrl).toMatch(/^https?:\/\/[^/]+\/p\/[0-9a-f]{16}$/);
    expect(job.spec.text.line1).toBe(details.slipLine1);

    expect(await drain()).toEqual(["done"]);
    expect(await slips.getSlipJob(A, id)).toMatchObject({ state: "done", parts: 1, done: 1 });

    const links = await slips.slipDownloads(A, id);
    expect(links).toHaveLength(1);
    const res = await fetch(links![0].url);
    expect(res.ok).toBe(true);
    expect(res.headers.get("content-disposition")).toContain("attachment");
    const pdf = await PDFDocument.load(new Uint8Array(await res.arrayBuffer()));
    expect(pdf.getPageCount()).toBe(Math.ceil(40 / 6));

    // nothing changed: same job, same file, no new work
    expect(await slips.requestSlips(A, id)).toMatchObject({ state: "done" });
    expect((await jobRow(A, id)).id).toBe(job.id);
    expect(await worker.runOnePart()).toBe("idle");
  });

  test("a changed setting makes the PDFs stale; asking again replaces them", async () => {
    const id = await scannedList(A, 12);
    await slips.requestSlips(A, id);
    await drain();
    const [oldKey] = await partKeys(A, id);
    expect(await r2.headObject(oldKey)).not.toBeNull();

    await lists.updateListDetails(A, id, { ...details, slipFooter: "অন্য লেখা" });
    expect(await slips.getSlipJob(A, id)).toEqual({ state: "stale" });
    expect(await slips.slipDownloads(A, id)).toBeNull(); // never hand out a PDF with old text

    expect(await slips.requestSlips(A, id)).toMatchObject({ state: "queued" });
    expect(await r2.headObject(oldKey)).toBeNull();
    await drain();
    expect(await slips.getSlipJob(A, id)).toMatchObject({ state: "done" });
    expect((await jobRow(A, id)).spec.text.footer).toBe("অন্য লেখা");
  });

  test("a big list is split into parts that several workers share", async () => {
    const id = await scannedList(A, 3001); // 501 sheets at 6 per page: two parts
    expect(await slips.requestSlips(A, id)).toMatchObject({ state: "queued", total: 3001, parts: 2 });
    const results = await Promise.all([worker.runOnePart(), worker.runOnePart()]);
    expect(results.sort()).toEqual(["done", "done"]);
    expect(await slips.getSlipJob(A, id)).toMatchObject({ state: "done", parts: 2, done: 2 });
    const links = (await slips.slipDownloads(A, id))!;
    expect(links.map((l) => l.fileName)).toEqual([expect.stringMatching(/-slips-1-of-2\.pdf$/), expect.stringMatching(/-slips-2-of-2\.pdf$/)]);
    const last = await PDFDocument.load(new Uint8Array(await (await fetch(links[1].url)).arrayBuffer()));
    expect(last.getPageCount()).toBe(1); // the 3,001st voter
  }, 60_000);

  test("re-scanning a list drops its job; a worker still on it throws its PDF away", async () => {
    const id = await scannedList(A, 6);
    await slips.requestSlips(A, id);
    const { startProcessing } = await import("@/lib/data/ocr");
    await startProcessing(A, id, true);
    expect(await jobRow(A, id)).toBeUndefined();
    expect(await slips.getSlipJob(A, id)).toEqual({ state: "unavailable" });
    expect(await slips.requestSlips(A, id)).toEqual({ state: "unavailable" });
    expect(await worker.runOnePart()).toBe("idle");
  });

  test("a part that keeps failing fails its job after 3 tries; asking again starts over", async () => {
    const id = await scannedList(A, 6);
    await slips.requestSlips(A, id);
    const job = await jobRow(A, id);
    // a QR address too long for any QR code: the part cannot be made
    await tenant.withUser(A, (tx) =>
      tx
        .update(s.slipJobs)
        .set({ spec: { ...job.spec, qrUrl: `https://voteslip.example/p/${"x".repeat(5000)}` } })
        .where(drizzle.eq(s.slipJobs.id, job.id)),
    );
    expect(await drain()).toEqual(["retry", "retry", "failed"]);
    const v = await slips.getSlipJob(A, id);
    expect(v).toMatchObject({ state: "failed" });
    expect(await slips.slipDownloads(A, id)).toBeNull();

    expect(await slips.requestSlips(A, id)).toMatchObject({ state: "queued" });
    expect((await jobRow(A, id)).id).not.toBe(job.id);
    expect(await drain()).toEqual(["done"]);
  });

  test("another user can neither see, ask for nor download a list's slips", async () => {
    const id = await scannedList(A, 6);
    await slips.requestSlips(A, id);
    await drain();
    expect(await slips.getSlipJob(B, id)).toEqual({ state: "unavailable" });
    expect(await slips.requestSlips(B, id)).toEqual({ state: "unavailable" });
    expect(await slips.slipDownloads(B, id)).toBeNull();
    expect(await jobRow(B, id)).toBeUndefined();
  });

  test("deleting the list deletes its slip PDFs", async () => {
    const id = await scannedList(A, 6);
    await slips.requestSlips(A, id);
    await drain();
    const [key] = await partKeys(A, id);
    expect(await r2.headObject(key)).not.toBeNull();
    const docs = await import("@/lib/data/documents");
    expect(await docs.deleteDocument(A, id)).toBe(true);
    expect(await r2.headObject(key)).toBeNull();
  });

  test("the home table: statuses of many lists at once; a poster change keeps the PDF, a text change does not", async () => {
    const ready = await scannedList(A, 6);
    const fresh = await scannedList(A, 6);
    await slips.requestSlips(A, ready);
    await drain();
    // the poster is shown on the QR page, never printed: changing it keeps the PDF current
    const image = await uploadFile(A, new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]), "image");
    expect(await up.setListPoster(A, ready, image)).toBe(true);
    const unknown = "00000000-0000-4000-8000-000000000000";
    const all = await slips.getSlipJobs(A, [ready, fresh, unknown]);
    expect(all[ready]).toMatchObject({ state: "done" });
    expect(all[fresh]).toEqual({ state: "none" });
    expect(all[unknown]).toEqual({ state: "unavailable" });
    expect(await slips.getSlipJobs(B, [ready])).toEqual({ [ready]: { state: "unavailable" } });
    await tenant.withUser(A, (tx) =>
      tx.update(s.voterDocuments).set({ posterFileId: null, slipFooter: "বদলানো লেখা" }).where(drizzle.eq(s.voterDocuments.id, ready)),
    );
    expect((await slips.getSlipJobs(A, [ready]))[ready]).toEqual({ state: "stale" });
  });

  test("banner design: prints the list's picture; a picture change makes it stale; classic keys unchanged", async () => {
    const id = await scannedList(A, 14);
    // classic first: the spec has no design and hashes as before migration 0018
    await slips.requestSlips(A, id);
    const classic = await jobRow(A, id);
    expect(classic.spec.design).toBeUndefined();
    // (jsonb reorders keys, so the text is rebuilt in the order the server writes it)
    const t = classic.spec.text;
    const text = { line1: t.line1, line2: t.line2, footer: t.footer, centerName: t.centerName, areaName: t.areaName, wardNo: t.wardNo, digits: t.digits };
    expect(classic.fingerprint).toBe(slips.fingerprint({ perPage: 6, text, qrUrl: classic.spec.qrUrl }, await sourceKey(A, id), 14));
    await drain();

    const { createCanvas } = await import("@napi-rs/canvas");
    const jpeg = (gray: string) => {
      const c = createCanvas(300, 150);
      const ctx = c.getContext("2d");
      ctx.fillStyle = gray;
      ctx.fillRect(0, 0, 300, 150);
      return new Uint8Array(c.toBuffer("image/jpeg"));
    };
    const pic = await uploadFile(A, jpeg("#444"), "image", "banner.jpg");
    expect(await up.setListPoster(A, id, pic)).toBe(true);
    expect(await slips.getSlipJob(A, id)).toMatchObject({ state: "done" }); // classic never prints it

    // the banner design at 4 per page: 2 × 2 on A4 portrait
    const { listDetailsSchema } = await import("@/lib/validation/slip");
    const d = listDetailsSchema.parse({ ...details, perPage: 4, design: "banner", orientation: "portrait" });
    await lists.updateListDetails(A, id, d);
    expect(await slips.getSlipJob(A, id)).toEqual({ state: "stale" });
    await slips.requestSlips(A, id);
    const job = await jobRow(A, id);
    expect(job.spec).toMatchObject({ design: "banner", perPage: 4 });
    expect(job.spec.pictureKey).toBeTruthy();
    expect(await drain()).toEqual(["done"]);
    const [key] = await partKeys(A, id);
    const pdf = await PDFDocument.load(await r2.readObject(key));
    expect(pdf.getPageCount()).toBe(4); // 14 voters, 4 per page
    expect(pdf.getPage(0).getHeight()).toBeGreaterThan(pdf.getPage(0).getWidth()); // portrait
    // the orientation it always had (banner 4: portrait) hashes as before 0020; the other way up does not
    const src = await sourceKey(A, id);
    const portrait = slips.fingerprint({ ...job.spec, orientation: "portrait" }, src, 14);
    expect(slips.fingerprint({ ...job.spec, orientation: undefined }, src, 14)).toBe(portrait);
    expect(slips.fingerprint({ ...job.spec, orientation: "landscape" }, src, 14)).not.toBe(portrait);

    // a different picture is printed differently: stale again
    const other = await uploadFile(A, jpeg("#888"), "image", "other.jpg");
    expect(await up.setListPoster(A, id, other)).toBe(true);
    expect(await slips.getSlipJob(A, id)).toEqual({ state: "stale" });

    // the first sheet for the preview: positions only, in cut-and-stack order (14 voters → 3 sheets)
    const sheet = await lists.firstSheet(A, id);
    expect(sheet?.total).toBe(14);
    expect(sheet?.slots.map((v) => v?.serialNo ?? null)).toEqual([1, 4, 7, 10, 13, null]);
    expect((await lists.firstSheet(A, id, 4))?.slots.map((v) => v?.serialNo ?? null)).toEqual([1, 5, 9, 13]);
    expect(await lists.firstSheet(B, id)).toBeNull();
  });

  test("home rows: own lists only, newest first, with voter counts and gender", async () => {
    const id = await scannedList(A, 7);
    await lists.updateListDetails(A, id, { ...details, gender: "female" });
    const { rows, total } = await lists.listSavedLists(A, { page: 1, size: 100 }, parseListFilters({}));
    expect(rows[0]).toMatchObject({ id, voterCount: 7, gender: "female", centerName: details.centerName, perPage: 6, status: "ocr_done" });
    expect(total).toBe(rows.length);
    expect((await lists.listSavedLists(B, { page: 1, size: 10 }, parseListFilters({}))).rows.map((r) => r.id)).not.toContain(id);
  });

  test("generated list: PDF-state filter, chip counts and sorting", async () => {
    const view = (f: Record<string, string>) => lists.listSavedLists(A, { page: 1, size: 100 }, parseListFilters(f));
    const small = await scannedList(A, 3);
    const big = await scannedList(A, 9);
    await slips.requestSlips(A, big);
    const making = await view({ st: "making" });
    expect(making.rows.map((r) => r.id)).toContain(big);
    expect(making.rows.map((r) => r.id)).not.toContain(small);
    expect((await view({ st: "none" })).rows.map((r) => r.id)).toContain(small);
    const all = await view({});
    expect(all.counts.all).toBe(all.total);
    expect(all.counts.done + all.counts.making + all.counts.none + all.counts.problem).toBe(all.counts.all);
    const byVoters = (await view({ sort: "voters", dir: "asc" })).rows.map((r) => r.voterCount);
    expect(byVoters).toEqual([...byVoters].sort((a, b) => a - b));
    expect((await lists.listSavedLists(B, { page: 1, size: 10 }, parseListFilters({ st: "making" }))).total).toBe(0);
  });

  test("generated list: a list whose text changed after its PDF counts and filters as 'no PDF'; design filter", async () => {
    const view = (f: Record<string, string>) => lists.listSavedLists(A, { page: 1, size: 100 }, parseListFilters(f));
    const id = await scannedList(A, 4);
    await slips.requestSlips(A, id);
    const before = await view({});
    expect((await view({ st: "making" })).rows.map((r) => r.id)).toContain(id);
    await lists.updateListDetails(A, id, { ...details, slipLine1: "নতুন শিরোনাম" });
    expect((await slips.getSlipJob(A, id)).state).toBe("stale");
    const after = await view({});
    expect(after.counts.making).toBe(before.counts.making - 1);
    expect(after.counts.none).toBe(before.counts.none + 1);
    expect(after.counts.done + after.counts.making + after.counts.none + after.counts.problem).toBe(after.counts.all);
    expect((await view({ st: "making" })).rows.map((r) => r.id)).not.toContain(id);
    const none = await view({ st: "none" });
    expect(none.rows.map((r) => r.id)).toContain(id);
    expect(none.total).toBe(after.counts.none);

    await lists.updateListDetails(A, id, { ...details, slipLine1: "নতুন শিরোনাম", design: "banner", perPage: 4 });
    const banner = await view({ design: "banner" });
    expect(banner.rows.find((r) => r.id === id)).toMatchObject({ design: "banner", perPage: 4 });
    expect(banner.rows.every((r) => r.design === "banner")).toBe(true);
    expect((await view({ design: "classic" })).rows.map((r) => r.id)).not.toContain(id);
  });

  test("the home form's slip text becomes the next list's default, other settings kept", async () => {
    const settings = await import("@/lib/data/settings");
    await settings.updateSlipDefaults(B, { slipLine1: "এক", slipLine2: "দুই", slipFooter: "তিন", perPage: 4 });
    const now = await settings.getSettings(B);
    expect(now).toMatchObject({ slipLine1: "এক", slipLine2: "দুই", slipFooter: "তিন", perPage: 4, retentionDays: 90 });
    await settings.updateSlipDefaults(B, { slipLine1: "চার", slipLine2: "", slipFooter: "", perPage: 6 });
    expect(await settings.getSettings(B)).toMatchObject({ slipLine1: "চার", perPage: 6, digits: now.digits });
  });

  test("text sizes: remembered for the next list, printed, and only a change makes the PDF stale", async () => {
    const settings = await import("@/lib/data/settings");
    const { slipTextSchema } = await import("@/lib/validation/slip");
    // the defaults hash exactly as before 0025: no style in the spec
    const id = await scannedList(A, 6);
    await slips.requestSlips(A, id);
    expect((await jobRow(A, id)).spec.style).toBeUndefined();
    await drain();

    const textStyle = { "classic6-landscape": { line1: { size: 36, weight: 700 as const }, center: { size: 22, weight: 400 as const } } };
    await settings.updateSlipDefaults(A, slipTextSchema.parse({ slipLine1: "এক", slipLine2: "দুই", slipFooter: "তিন", perPage: 6, textStyle }));
    expect((await settings.getSettings(A)).textStyle).toEqual(textStyle);
    // text saved without sizes keeps the remembered sizes
    await settings.updateSlipDefaults(A, slipTextSchema.parse({ slipLine1: "এক", slipLine2: "দুই", slipFooter: "তিন", perPage: 6 }));
    expect((await settings.getSettings(A)).textStyle).toEqual(textStyle);

    // a new list starts with them and prints them
    const next = await scannedList(A, 6);
    expect((await lists.getListDetails(A, next))?.textStyle).toEqual(textStyle);
    await slips.requestSlips(A, next);
    const job = await jobRow(A, next);
    expect(job.spec.style).toEqual(textStyle["classic6-landscape"]);
    expect(await drain()).toEqual(["done"]);

    // the first list kept its own copy: its PDF is still current
    expect((await slips.getSlipJob(A, id)).state).toBe("done");
    // changing the new list's sizes makes its PDF stale; going back to them makes it current again
    const d = (await lists.getListDetails(A, next))!;
    const keep = { centerName: d.centerName, areaName: d.areaName, wardNo: d.wardNo, slipLine1: d.slipLine1, slipLine2: d.slipLine2, slipFooter: d.slipFooter, perPage: d.perPage };
    await lists.updateListDetails(A, next, { ...keep, textStyle: {} });
    expect((await slips.getSlipJob(A, next)).state).toBe("stale");
    await lists.updateListDetails(A, next, { ...keep, textStyle });
    expect((await slips.getSlipJob(A, next)).state).toBe("done");
  });

  test("text sizes: saved per user as they change, reset, and kept apart by orientation", async () => {
    const settings = await import("@/lib/data/settings");
    const { styleBookSchema } = await import("@/lib/slips/text-style");
    const { listDetailsSchema } = await import("@/lib/validation/slip");
    const portrait = { "classic6-portrait": { line1: { size: 24, weight: 900 as const } } };
    await settings.saveTextStyle(A, styleBookSchema.parse(portrait));
    expect((await settings.getSettings(A)).textStyle).toEqual(portrait);
    // another user's sizes are their own
    await settings.saveTextStyle(B, styleBookSchema.parse({ "banner4-portrait": { footer: { size: 40, weight: 700 } } }));
    expect((await settings.getSettings(A)).textStyle).toEqual(portrait);

    // a list made now copies them; printed portrait it uses the portrait sizes
    const id = await scannedList(A, 6);
    const d = (await lists.getListDetails(A, id))!;
    const keep = { centerName: d.centerName, areaName: d.areaName, wardNo: d.wardNo, slipLine1: d.slipLine1, slipLine2: d.slipLine2, slipFooter: d.slipFooter, perPage: d.perPage };
    await lists.updateListDetails(A, id, listDetailsSchema.parse({ ...keep, orientation: "portrait" }));
    await slips.requestSlips(A, id);
    expect((await jobRow(A, id)).spec.style).toEqual(portrait["classic6-portrait"]);
    await drain();
    // landscape has nothing changed: the spec carries no style
    await lists.updateListDetails(A, id, listDetailsSchema.parse({ ...keep, orientation: "landscape" }));
    await slips.requestSlips(A, id);
    expect((await jobRow(A, id)).spec.style).toBeUndefined();
    await drain();

    // reset: nothing stored, the next list starts on today's sizes
    await settings.saveTextStyle(A, {});
    expect((await settings.getSettings(A)).textStyle).toEqual({});
  });

  async function partKeys(user: string, documentId: string): Promise<string[]> {
    const rows = await tenant.withUser(user, (tx) =>
      tx
        .select({ key: s.slipParts.r2Key })
        .from(s.slipParts)
        .innerJoin(s.slipJobs, drizzle.eq(s.slipJobs.id, s.slipParts.jobId))
        .where(drizzle.eq(s.slipJobs.documentId, documentId)),
    );
    return rows.map((r) => r.key!);
  }
});
