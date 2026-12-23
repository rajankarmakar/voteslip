import type { AccountEventKind } from "@/lib/db/schema";
import { daysLeft } from "./plan";

const DAY_MS = 24 * 60 * 60 * 1000;

export type TimelineEvent = { id: number; kind: AccountEventKind; at: Date; detail: Record<string, string | number | null> };

/** Not yet happened: shown on top with "আসছে". */
export type Upcoming = { kind: "reminder_7d" | "reminder_1d" | "ends"; at: Date };

/**
 * What is still to come in the paid run that covers now: the reminders the daily job will
 * write (unless already written for this run) and the end itself, latest first like the list.
 * No run, or a cancelled one, has nothing to come.
 */
export function upcoming(run: { endsAt: Date } | null, events: TimelineEvent[], now: Date): Upcoming[] {
  if (!run || run.endsAt <= now) return [];
  const left = daysLeft(run.endsAt, now);
  const endIso = run.endsAt.toISOString();
  // a reminder already written for this run's end (its detail carries endsAt)
  const sent = (kind: AccountEventKind) =>
    events.some((e) => e.kind === kind && typeof e.detail.endsAt === "string" && new Date(e.detail.endsAt).toISOString() === endIso);
  const out: Upcoming[] = [{ kind: "ends", at: run.endsAt }];
  if (left > 1 && !sent("reminder_1d")) out.push({ kind: "reminder_1d", at: new Date(run.endsAt.getTime() - DAY_MS) });
  if (left > 7 && !sent("reminder_7d")) out.push({ kind: "reminder_7d", at: new Date(run.endsAt.getTime() - 7 * DAY_MS) });
  return out;
}
