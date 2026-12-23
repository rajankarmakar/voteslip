import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { withUser } from "@/lib/db/tenant";

// The admin's activity log: plan changes, cancels, suspensions and expiries from the user
// timelines (account_events, 0021), and saves of prices and payment numbers (0023), newest
// first. Reminders are the user's, not activity. Read-only: nothing here changes a row.
// Runs as the admin through RLS; no voter table is read.

export const LOG_TYPES = ["all", "plan", "cancel", "status", "expired", "settings"] as const;
export type LogType = (typeof LOG_TYPES)[number];

const KINDS: Record<Exclude<LogType, "all" | "settings">, string[]> = {
  plan: ["activated", "renewed"],
  cancel: ["cancelled"],
  status: ["suspended", "unsuspended"],
  expired: ["expired"],
};
const ALL_KINDS = Object.values(KINDS).flat();

export type LogRow = {
  src: "event" | "settings";
  id: number;
  at: Date;
  kind: string;
  /** the user it is about (null for settings) */
  ownerId: string | null;
  detail: Record<string, unknown>;
  /** the payment's TrxID or reference, for a plan entry */
  reference: string | null;
};

export type LogQuery = {
  type: LogType;
  /** only these users' entries (a search); null = everyone */
  ownerIds: string[] | null;
  limit: number;
  offset: number;
};

export async function adminLog(adminId: string, q: LogQuery): Promise<{ rows: LogRow[]; total: number }> {
  const kinds = q.type === "all" ? ALL_KINDS : q.type === "settings" ? [] : KINDS[q.type];
  const withSettings = (q.type === "all" || q.type === "settings") && q.ownerIds === null;
  if (q.ownerIds?.length === 0 || (kinds.length === 0 && !withSettings)) return { rows: [], total: 0 };

  const list = (xs: string[]) => sql.join(xs.map((x) => sql`${x}`), sql`, `);
  const parts: SQL[] = [];
  if (kinds.length) {
    const who = q.ownerIds ? sql`and e.owner_id in (${list(q.ownerIds)})` : sql``;
    parts.push(sql`
      select 'event' as src, e.id, e.at, e.kind, e.owner_id, e.detail, s.reference
      from account_events e left join subscriptions s on s.id = e.subscription_id
      where e.kind in (${list(kinds)}) ${who}`);
  }
  if (withSettings) {
    parts.push(sql`
      select 'settings' as src, h.id, h.at, 'settings' as kind, null as owner_id, h.changes as detail, null as reference
      from app_settings_history h`);
  }
  const union = sql.join(parts, sql` union all `);

  return withUser(adminId, async (tx) => {
    const [{ n }] = (await tx.execute(sql`select count(*)::int as n from (${union}) log`)) as unknown as { n: number }[];
    const rows = (await tx.execute(sql`
      select * from (${union}) log
      order by at desc, id desc
      limit ${q.limit} offset ${q.offset}`)) as unknown as {
      src: "event" | "settings";
      id: string | number;
      at: Date | string;
      kind: string;
      owner_id: string | null;
      detail: Record<string, unknown>;
      reference: string | null;
    }[];
    return {
      total: n,
      rows: rows.map((r) => ({
        src: r.src,
        id: Number(r.id),
        at: new Date(r.at),
        kind: r.kind,
        ownerId: r.owner_id,
        detail: r.detail,
        reference: r.reference,
      })),
    };
  });
}
