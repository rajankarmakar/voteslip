import { expect, test } from "bun:test";
import { upcoming, type TimelineEvent } from "@/lib/billing/timeline";

const dhaka = (s: string) => new Date(`${s}+06:00`);
const END = dhaka("2027-06-28T11:20:00");
const run = { endsAt: END };
const ev = (kind: TimelineEvent["kind"], endsAt: Date | null): TimelineEvent => ({
  id: 1, kind, at: dhaka("2027-06-21T10:00:00"), detail: endsAt ? { endsAt: endsAt.toISOString() } : {},
});

test("far from the end: the end, the 1-day and the 7-day reminders, latest first", () => {
  const u = upcoming(run, [], dhaka("2027-01-01T10:00:00"));
  expect(u.map((x) => x.kind)).toEqual(["ends", "reminder_1d", "reminder_7d"]);
  expect(u[0].at).toEqual(END);
});

test("within 7 days the 7-day reminder is no longer to come; on the last day neither is", () => {
  expect(upcoming(run, [], dhaka("2027-06-23T10:00:00")).map((x) => x.kind)).toEqual(["ends", "reminder_1d"]);
  expect(upcoming(run, [], dhaka("2027-06-27T10:00:00")).map((x) => x.kind)).toEqual(["ends"]);
});

test("a reminder already sent for this end is not shown again; one for an older end doesn't count", () => {
  const now = dhaka("2027-01-01T10:00:00");
  expect(upcoming(run, [ev("reminder_1d", END)], now).map((x) => x.kind)).toEqual(["ends", "reminder_7d"]);
  expect(upcoming(run, [ev("reminder_1d", dhaka("2026-12-28T11:20:00"))], now).length).toBe(3);
});

test("no run, or one already over: nothing to come", () => {
  expect(upcoming(null, [], dhaka("2027-01-01T10:00:00"))).toEqual([]);
  expect(upcoming(run, [], dhaka("2027-07-01T10:00:00"))).toEqual([]);
});
