// The daily plan job (migration 0024, lib/data/plan-daily): reminders 7 days and 1 day before a
// paid run ends, and "expired" once it has, each once per period; renewed and cancelled
// periods get none. Then the user's own timeline (lib/data/timeline) and what is still to come.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import postgres from "postgres";

const ownerUrl = process.env.TEST_DATABASE_URL_MIGRATE;
const ONE = "user_daily_one"; // one 6-month period, not renewed
const RENEWED = "user_daily_renewed"; // renewed before the end
const CANCELLED = "user_daily_cancelled";
const OLD = "user_daily_old"; // ended before the job first ran
const USERS = [ONE, RENEWED, CANCELLED, OLD];
const dhaka = (s: string) => new Date(`${s}+06:00`);

describe.skipIf(!process.env.TEST_DATABASE_URL || !ownerUrl)("daily plan job", () => {
  let owner: postgres.Sql | undefined;
  let job: typeof import("@/lib/data/plan-daily");

  const clean = async () => {
    await owner!`delete from account_events where owner_id in ${owner!(USERS)}`;
    await owner!`delete from subscriptions where owner_id in ${owner!(USERS)}`;
  };
  const period = (u: string, from: string, to: string, cancelled = false) =>
    owner!`insert into subscriptions (owner_id, plan, starts_at, ends_at, amount_bdt, method, created_by, cancelled_at, cancelled_by)
      values (${u}, '6m', ${dhaka(from)}, ${dhaka(to)}, 1000, 'bkash', 'test',
              ${cancelled ? dhaka("2026-12-01T10:00:00") : null}, ${cancelled ? "test" : null})`;
  const events = async (u: string) =>
    (await owner!`select kind, at from account_events where owner_id = ${u} order by at, id`).map((r) => ({ kind: r.kind as string, at: r.at as Date }));
  const run = (at: string) => job.runPlanDaily(dhaka(at));

  beforeAll(async () => {
    owner = postgres(ownerUrl!, { max: 1, onnotice: () => {} });
    job = await import("@/lib/data/plan-daily");
    await clean();
    await period(ONE, "2026-06-28T11:20:00", "2026-12-28T11:20:00");
    await period(RENEWED, "2026-06-28T11:20:00", "2026-12-28T11:20:00");
    await period(RENEWED, "2026-12-28T11:20:00", "2027-06-28T11:20:00");
    await period(CANCELLED, "2026-06-25T09:00:00", "2026-12-25T09:00:00", true);
    await period(OLD, "2026-06-10T09:00:00", "2026-12-10T09:00:00");
  });
  afterAll(async () => {
    if (owner) await clean();
    await owner?.end();
  });

  test("5 days before the end: the 7-day reminder; an ended run: expired, stamped at its end", async () => {
    await run("2026-12-23T10:00:00");
    expect((await events(ONE)).map((e) => e.kind)).toEqual(["reminder_7d"]);
    expect(await events(OLD)).toEqual([{ kind: "expired", at: dhaka("2026-12-10T09:00:00") }]);
  });

  test("running again the same day adds nothing", async () => {
    await run("2026-12-23T18:00:00");
    expect((await events(ONE)).length).toBe(1);
    expect((await events(OLD)).length).toBe(1);
  });

  test("the day before: the 1-day reminder; after the end: expired, once", async () => {
    await run("2026-12-27T08:00:00");
    expect((await events(ONE)).map((e) => e.kind)).toEqual(["reminder_7d", "reminder_1d"]);
    await run("2026-12-29T08:00:00");
    await run("2026-12-30T08:00:00");
    const all = await events(ONE);
    expect(all.map((e) => e.kind)).toEqual(["reminder_7d", "reminder_1d", "expired"]);
    expect(all[2].at).toEqual(dhaka("2026-12-28T11:20:00"));
  });

  test("a renewed run gets no reminder or expiry at the old end; a cancelled one gets none at all", async () => {
    expect(await events(RENEWED)).toEqual([]);
    expect(await events(CANCELLED)).toEqual([]);
  });

  test("the user's timeline: their own entries only, and what is still to come", async () => {
    const { getMyPlan } = await import("@/lib/data/timeline");
    const { upcoming } = await import("@/lib/billing/timeline");
    await owner!`delete from account_events where owner_id = ${ONE} and kind <> 'reminder_7d'`;
    const me = await getMyPlan(ONE, dhaka("2026-12-24T10:00:00"));
    expect(me.events.map((e) => e.kind)).toEqual(["reminder_7d"]);
    expect(me.entitlement).toMatchObject({ kind: "paid", daysLeft: 4 });
    // 7-day reminder already written for this end: only the 1-day one and the end remain
    expect(upcoming(me.run, me.events, me.now).map((u) => u.kind)).toEqual(["ends", "reminder_1d"]);
    const other = await getMyPlan(OLD, dhaka("2026-12-24T10:00:00"));
    expect(other.events.map((e) => e.kind)).toEqual(["expired"]);
    expect(other.run).toBeNull();
  });
});
