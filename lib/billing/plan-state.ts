// Which of the design's plan states a user is in (the plan card, the sidebar, the new-slip
// form). Pure: from the entitlement lib/billing/plan computed. "Out" states can't make PDFs.
import type { Entitlement } from "./plan";

/** A paid plan "ends soon" from this many days before (the reminder banner). */
export const ENDS_SOON_DAYS = 7;

export type PlanState =
  | "free" // free plan, PDFs left this month
  | "freeOut" // free plan, this month's PDFs used
  | "paid"
  | "endsSoon" // paid, ending within ENDS_SOON_DAYS
  | "expired" // a paid period ran out, now free, PDFs left
  | "expiredOut" // ran out and this month's free PDFs used: "renew"
  | "suspended";

export function planState(e: Entitlement): PlanState {
  if (e.kind === "suspended") return "suspended";
  if (e.kind === "paid") return e.daysLeft <= ENDS_SOON_DAYS ? "endsSoon" : "paid";
  const expired = e.lastPaidEnd !== null && !e.lastCancelled;
  if (e.left > 0) return expired ? "expired" : "free";
  return expired ? "expiredOut" : "freeOut";
}

/** Whether new PDFs are blocked (the server checks again when one is asked for). */
export const canMakePdfs = (s: PlanState) => s !== "freeOut" && s !== "expiredOut" && s !== "suspended";
