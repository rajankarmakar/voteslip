// SaaS PR 3: the plan limit on making slip PDFs (lib/data/slips requestSlips + lib/data/plan).
// The check and the recorded use share one transaction; re-downloads and failed retries are free.
// Synthetic lists only (no personal data). Plans and suspensions are written with the owner role.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import postgres from "postgres";
import { syntheticVoterList } from "../helpers/synthetic-list";
import { uploadedList } from "../helpers/lists";

const ownerUrl = process.env.TEST_DATABASE_URL_MIGRATE;
const ready = !!(process.env.TEST_DATABASE_URL && ownerUrl && process.env.R2_BUCKET && process.env.R2_ENDPOINT);

describe.skipIf(!ready)("the plan limit on making PDFs", () => {
  const FREE = "user_pdflimit_free";
  const RACE = "user_pdflimit_race";
  const GONE = "user_pdflimit_expired";
  const HELD = "user_pdflimit_suspended";
  const PAID = "user_pdflimit_paid";
  const users = [FREE, RACE, GONE, HELD, PAID];
  let owner: postgres.Sql | undefined;
  let slips: typeof import("@/lib/data/slips");
  let lists: typeof import("@/lib/data/lists");
  let plan: typeof import("@/lib/data/plan");
  let tenant: typeof import("@/lib/db/tenant");
  let s: typeof import("@/lib/db/schema");
  let drizzle: typeof import("drizzle-orm");
  let limit = 3;

  const details = {
    centerName: "কেন্দ্র",
    areaName: "এলাকা",
    wardNo: 3,
    slipLine1: "প্রথম লাইন",
    slipLine2: "দ্বিতীয় লাইন",
    slipFooter: "নিচের লাইন",
    perPage: 6 as const,
  };

  /** A scanned, checked list of `count` synthetic voters, ready to print. */
  async function scannedList(user: string, count: number) {
    const list = await syntheticVoterList(count);
    const { documentId: id } = await uploadedList(user, list.pdf);
    if (!(await lists.scanState(user, id))) await tenant.withUser(user, async (tx) => {
      await tx.insert(s.voters).values(
        list.voters.map((v, k) => ({ ownerId: user, documentId: id, serialNo: k + 1, readSerial: k + 1, pageNo: v.pageNo, bbox: v.bbox })),
      );
      await tx.update(s.voterDocuments).set({ status: "ocr_done" }).where(drizzle.eq(s.voterDocuments.id, id));
    });
    await lists.updateListDetails(user, id, details);
    return id;
  }

  const used = async (u: string) => (await owner!`select count(*)::int as n from pdf_usage where owner_id = ${u}`)[0].n as number;
  const jobs = async (u: string) => (await owner!`select count(*)::int as n from slip_jobs where owner_id = ${u}`)[0].n as number;
  /** `n` PDFs already made this month (rows only: no lists behind them). */
  const spend = async (u: string, n: number) => {
    for (let i = 0; i < n; i++) await owner!`insert into pdf_usage (owner_id, document_id) values (${u}, ${crypto.randomUUID()})`;
  };

  const clean = async () => {
    const acc = await import("@/lib/data/account");
    for (const u of users) await acc.deleteAllUserData(u);
    await owner!`delete from account_events where owner_id in ${owner!(users)}`;
    await owner!`delete from subscriptions where owner_id in ${owner!(users)}`;
    await owner!`delete from account_status where owner_id in ${owner!(users)}`;
    await owner!`delete from pdf_usage where owner_id in ${owner!(users)}`;
  };

  beforeAll(async () => {
    process.env.APP_ORIGIN ??= "https://voteslip.test";
    owner = postgres(ownerUrl!, { max: 1, onnotice: () => {} });
    slips = await import("@/lib/data/slips");
    lists = await import("@/lib/data/lists");
    plan = await import("@/lib/data/plan");
    tenant = await import("@/lib/db/tenant");
    s = await import("@/lib/db/schema");
    drizzle = await import("drizzle-orm");
    await clean();
    const e = await plan.getEntitlement(FREE);
    if (e.kind === "free") limit = e.limit;
  });
  afterAll(async () => {
    if (owner) await clean();
    await owner?.end();
  });

  test("free: each new PDF counts; past the limit nothing is made; re-downloads stay free", async () => {
    const ids: string[] = [];
    for (let i = 0; i < limit; i++) {
      const id = await scannedList(FREE, 8 + i);
      ids.push(id);
      expect(await slips.requestSlips(FREE, id)).toMatchObject({ state: "queued" });
    }
    expect(await used(FREE)).toBe(limit);

    // one more list: refused, with what the message needs, and no job made or use recorded
    const extra = await scannedList(FREE, 20);
    const r = await slips.requestSlips(FREE, extra);
    expect(r).toMatchObject({ state: "blocked", reason: "free_limit", limit, note: null });
    expect(r.state === "blocked" && new Date(r.resetsAt!).getTime()).toBeGreaterThan(Date.now());
    expect(await slips.getSlipJob(FREE, extra)).toEqual({ state: "none" });
    expect([await used(FREE), await jobs(FREE)]).toEqual([limit, limit]);

    // asking again for an unchanged list reuses its PDFs: allowed, not counted
    expect(await slips.requestSlips(FREE, ids[0])).toMatchObject({ state: "queued" });
    expect(await used(FREE)).toBe(limit);

    // a failed job retried with the same settings was already counted: allowed
    await owner!`update slip_jobs set status = 'failed', error = 'test' where document_id = ${ids[1]}`;
    expect(await slips.requestSlips(FREE, ids[1])).toMatchObject({ state: "queued" });
    expect(await used(FREE)).toBe(limit);

    // after an edit it is a new PDF: refused, and the old PDFs are kept
    await lists.updateListDetails(FREE, ids[2], { ...details, slipLine1: "নতুন লাইন" });
    expect(await slips.requestSlips(FREE, ids[2])).toMatchObject({ state: "blocked", reason: "free_limit" });
    expect(await jobs(FREE)).toBe(limit);
  });

  test("two asks at once for the last free PDF: exactly one is made", async () => {
    await spend(RACE, limit - 1);
    const a = await scannedList(RACE, 11);
    const b = await scannedList(RACE, 12);
    const states = (await Promise.all([slips.requestSlips(RACE, a), slips.requestSlips(RACE, b)])).map((r) => r.state).sort();
    expect(states).toEqual(["blocked", "queued"]);
    expect(await used(RACE)).toBe(limit);
  });

  test("a paid period that ran out, free PDFs used up: 'expired'", async () => {
    await owner!`insert into subscriptions (owner_id, plan, starts_at, ends_at, amount_bdt, method, created_by)
      values (${GONE}, '6m', now() - interval '200 days', now() - interval '10 days', 500, 'cash', 'test')`;
    await spend(GONE, limit);
    const id = await scannedList(GONE, 9);
    expect(await slips.requestSlips(GONE, id)).toMatchObject({ state: "blocked", reason: "expired", limit });
  });

  test("paid: no limit, and each PDF is still recorded", async () => {
    await owner!`insert into subscriptions (owner_id, plan, starts_at, ends_at, amount_bdt, method, created_by)
      values (${PAID}, '12m', now() - interval '1 day', now() + interval '1 year', 1000, 'bkash', 'test')`;
    await spend(PAID, limit);
    const id = await scannedList(PAID, 9);
    expect(await slips.requestSlips(PAID, id)).toMatchObject({ state: "queued" });
    expect(await used(PAID)).toBe(limit + 1);
  });

  test("suspended: refused even on a paid plan, with the admin's reason", async () => {
    await owner!`insert into subscriptions (owner_id, plan, starts_at, ends_at, amount_bdt, method, created_by)
      values (${HELD}, '12m', now() - interval '1 day', now() + interval '1 year', 1000, 'cash', 'test')`;
    await owner!`insert into account_status (owner_id, suspended, reason, updated_by) values (${HELD}, true, 'পেমেন্ট ফেরত গেছে', 'test')`;
    const id = await scannedList(HELD, 9);
    expect(await slips.requestSlips(HELD, id)).toMatchObject({ state: "blocked", reason: "suspended", note: "পেমেন্ট ফেরত গেছে" });
    expect(await used(HELD)).toBe(0);
    // they can still see their lists
    expect(await slips.getSlipJob(HELD, id)).toEqual({ state: "none" });
  });
});
