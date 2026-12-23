import Link from "next/link";
import type { LogRow } from "@/lib/data/admin-log";
import type { Dict } from "@/lib/i18n";
import { fmtDigits } from "@/lib/text";
import { Pill, day } from "./ui";

// How one activity-log entry reads: the action's badge, the user, the details. Shared by the
// activity page and the overview's recent activity.

export type Who = Map<string, { name: string | null; email: string | null }>;

export const when = (d: Date, digits: "bn" | "en") =>
  new Intl.DateTimeFormat(digits === "bn" ? "bn-BD" : "en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Dhaka" }).format(d);

const TONE: Record<string, "ok" | "warn" | "bad" | "plain" | "info"> = {
  activated: "ok",
  renewed: "ok",
  unsuspended: "ok",
  cancelled: "warn",
  suspended: "bad",
  expired: "plain",
  settings: "info",
};

export function ActionBadge({ kind, t }: { kind: string; t: Dict }) {
  const tone = TONE[kind] ?? "plain";
  const label = t.adminLog.kind[kind] ?? kind;
  if (tone === "info") return <span className="inline-block whitespace-nowrap rounded-full bg-[#e6eef8] px-2.5 py-0.5 text-[13px] text-[#1d4f8a]">{label}</span>;
  return <Pill kind={tone}>{label}</Pill>;
}

const str = (v: unknown) => (v === null || v === undefined ? null : String(v));

export function detailText(r: LogRow, t: Dict, digits: "bn" | "en"): string {
  const d = r.detail;
  const plan = d.plan === "6m" || d.plan === "12m" ? t.admin.planName[d.plan] : "";
  if (r.src === "settings") {
    return Object.entries(d as Record<string, [unknown, unknown]>)
      .map(([f, [from, to]]) => {
        const field = t.adminSettings.field[f as keyof typeof t.adminSettings.field] ?? f;
        if (f === "paymentNote") return t.adminLog.noteChanged(field);
        const show = (v: unknown) => {
          const s = str(v);
          if (s === null) return t.adminSettings.notSet;
          return f.startsWith("price") ? t.admin.money(Number(s)) : fmtDigits(s, digits);
        };
        return t.adminLog.changed(field, show(from), show(to));
      })
      .join(" · ");
  }
  switch (r.kind) {
    case "activated":
    case "renewed": {
      const method = d.method === "cash" || d.method === "bkash" || d.method === "bank" ? t.adminUser.methodLong[d.method] : null;
      const start = str(d.startsAt);
      const end = str(d.endsAt);
      return [
        plan,
        method,
        typeof d.amountBdt === "number" ? t.admin.money(d.amountBdt) : null,
        r.reference,
        start && end ? `${day(new Date(start), digits)} → ${day(new Date(end), digits)}` : null,
      ]
        .filter(Boolean)
        .join(" · ");
    }
    case "cancelled":
      return `${plan} ${t.adminLog.toFree}`.trim();
    case "expired":
      return t.adminLog.ended(plan);
    case "suspended":
      return t.adminUser.because(String(d.reason ?? ""));
    default:
      return "—";
  }
}

export function UserCell({ id, who, t }: { id: string | null; who: Who; t: Dict }) {
  if (!id) return <>—</>;
  const u = who.get(id);
  if (!u) return <span className="sub">{t.adminLog.goneUser}</span>;
  return (
    <Link href={`/admin/users/${id}`} className="text-[var(--color-ink)] no-underline hover:underline">
      {u.name ?? u.email ?? t.admin.noName}
    </Link>
  );
}
