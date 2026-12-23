import { Pill, day } from "@/app/admin/ui";
import type { TimelineEvent, Upcoming } from "@/lib/billing/timeline";
import type { Dict } from "@/lib/i18n";

// The account timeline (approved design: artifact AxYt5JpWNPhzvoFm31Whgo, boards AdminUser and
// UserAccount): what is still to come on top, then what happened, newest first, then joining.
// The same list for the user (Settings › সাবস্ক্রিপশন) and the super admin.

export function eventText(e: TimelineEvent, t: Dict): string {
  const d = e.detail;
  const plan = d.plan === "6m" || d.plan === "12m" ? t.adminUser.planOf[d.plan] : "";
  const method = d.method === "cash" || d.method === "bkash" || d.method === "bank" ? t.admin.method[d.method] : "";
  switch (e.kind) {
    case "joined":
      return t.adminUser.event.joined;
    case "activated":
      return t.adminUser.event.activated(plan, method);
    case "renewed":
      return t.adminUser.event.renewed(plan, method);
    case "cancelled":
      return t.adminUser.event.cancelled;
    case "expired":
      return t.adminUser.event.expired;
    case "reminder_7d":
      return t.adminUser.event.reminder7d;
    case "reminder_1d":
      return t.adminUser.event.reminder1d;
    case "suspended":
      return t.adminUser.event.suspended(String(d.reason ?? ""));
    case "unsuspended":
      return t.adminUser.event.unsuspended;
  }
}

const dot = { good: "bg-[var(--color-primary)]", warn: "bg-[#c26a12]", bad: "bg-[#a1251b]", plain: "bg-[#8a978f]" };
const dotOf = (k: TimelineEvent["kind"]): keyof typeof dot =>
  k === "activated" || k === "renewed" || k === "unsuspended" ? "good" : k === "suspended" ? "bad" : k.startsWith("reminder") ? "warn" : "plain";

export function Timeline({
  events,
  upcoming,
  joinedAt,
  freeLimit,
  t,
  digits,
}: {
  events: TimelineEvent[];
  upcoming: Upcoming[];
  joinedAt: Date | null;
  freeLimit: number;
  t: Dict;
  digits: "bn" | "en";
}) {
  const soon = (u: Upcoming) =>
    u.kind === "ends" ? t.adminUser.endsThenFree(freeLimit) : u.kind === "reminder_1d" ? t.adminUser.event.reminder1d : t.adminUser.event.reminder7d;
  return (
    <ol className="m-0 ml-[5px] list-none border-l-2 border-[#e3e9e5] p-0 pt-1">
      {upcoming.map((u) => (
        <li key={u.kind} className="relative pb-4 pl-5">
          <span aria-hidden="true" className="absolute -left-[7px] top-1.5 h-3 w-3 rounded-full border-2 border-[#c26a12] bg-white" />
          <span className="flex flex-col gap-0.5">
            <span className="sub text-[13px]">
              <Pill kind="warn">{t.adminUser.upcoming}</Pill> {day(u.at, digits)}
            </span>
            <span className="text-[15px]">{soon(u)}</span>
          </span>
        </li>
      ))}
      {events.map((ev) => (
        <li key={ev.id} className="relative pb-4 pl-5">
          <span aria-hidden="true" className={`absolute -left-[7px] top-1.5 h-3 w-3 rounded-full ${dot[dotOf(ev.kind)]}`} />
          <span className="flex flex-col gap-0.5">
            <span className="sub text-[13px]">{day(ev.at, digits)}</span>
            <span className="text-[15px]">{eventText(ev, t)}</span>
          </span>
        </li>
      ))}
      {joinedAt && (
        <li className="relative pb-1 pl-5">
          <span aria-hidden="true" className={`absolute -left-[7px] top-1.5 h-3 w-3 rounded-full ${dot.plain}`} />
          <span className="flex flex-col gap-0.5">
            <span className="sub text-[13px]">{day(joinedAt, digits)}</span>
            <span className="text-[15px]">{t.adminUser.event.joined}</span>
          </span>
        </li>
      )}
    </ol>
  );
}
