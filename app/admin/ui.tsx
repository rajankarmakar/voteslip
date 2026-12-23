import type { AdminUserRow } from "@/lib/billing/admin-users";
import type { Dict } from "@/lib/i18n";

// Bits the admin pages share: dates in Dhaka time, the plan badge and the days-left cell.

export const day = (d: Date, digits: "bn" | "en") =>
  new Intl.DateTimeFormat(digits === "bn" ? "bn-BD" : "en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Dhaka" }).format(d);

export const today = (d: Date, digits: "bn" | "en") =>
  new Intl.DateTimeFormat(digits === "bn" ? "bn-BD" : "en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Dhaka" }).format(d);

const pill = "inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-[13px] leading-normal";
const tone = {
  ok: "bg-[var(--color-primary-tint)] text-[#0b5a41]",
  warn: "bg-[var(--color-warning-bg)] text-[#8a4107]",
  bad: "bg-[#fdecea] text-[#a1251b]",
  plain: "bg-[#eceee9] text-[#3d4a43]",
};

export function Pill({ kind, children }: { kind: keyof typeof tone; children: React.ReactNode }) {
  return <span className={`${pill} ${tone[kind]}`}>{children}</span>;
}

export function PlanBadge({ row, t }: { row: AdminUserRow; t: Dict }) {
  if (row.status === "suspended") return <Pill kind="bad">{t.admin.suspended}</Pill>;
  if (row.plan) return <Pill kind="ok">{t.admin.planActive(t.admin.planName[row.plan])}</Pill>;
  return <Pill kind="plain">{row.expired ? t.admin.freeExpired : t.admin.free}</Pill>;
}

export function DaysLeft({ row, t, long = false }: { row: AdminUserRow; t: Dict; long?: boolean }) {
  if (row.daysLeft === null) return <>—</>;
  const text = long ? t.admin.daysLeft(row.daysLeft) : t.admin.days(row.daysLeft);
  return row.status === "soon" ? <Pill kind="warn">{text}</Pill> : <>{text}</>;
}
