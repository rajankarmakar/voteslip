import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { Entitlement } from "@/lib/billing/plan";
import { canMakePdfs, planState, type PlanState } from "@/lib/billing/plan-state";
import { makeT } from "@/lib/i18n";
import { PlanCard, SidebarPlan } from "@/app/(app)/plan/PlanCard";

const day = new Date("2027-01-01T00:00:00+06:00");
const free = (patch: Partial<Extract<Entitlement, { kind: "free" }>> = {}): Entitlement => ({
  kind: "free", used: 1, limit: 3, left: 2, resetsAt: day, lastPaidEnd: null, lastCancelled: false, ...patch,
});
const paid = (daysLeft: number): Entitlement => ({ kind: "paid", plan: "6m", startsAt: day, endsAt: day, daysLeft });

const cases: [string, Entitlement, PlanState, boolean][] = [
  ["free with PDFs left", free(), "free", true],
  ["free, all used", free({ used: 3, left: 0 }), "freeOut", false],
  ["paid, far from the end", paid(40), "paid", true],
  ["paid, 7 days left", paid(7), "endsSoon", true],
  ["paid, last day", paid(0), "endsSoon", true],
  ["ran out, PDFs left", free({ lastPaidEnd: day }), "expired", true],
  ["ran out, all used", free({ lastPaidEnd: day, used: 3, left: 0 }), "expiredOut", false],
  ["cancelled is plain free", free({ lastPaidEnd: day, lastCancelled: true }), "free", true],
  ["cancelled, all used", free({ lastPaidEnd: day, lastCancelled: true, used: 3, left: 0 }), "freeOut", false],
  ["suspended", { kind: "suspended", reason: null }, "suspended", false],
];

for (const [name, e, state, can] of cases)
  test(`plan state: ${name}`, () => {
    expect(planState(e)).toBe(state);
    expect(canMakePdfs(planState(e))).toBe(can);
  });

const t = makeT("bn", "bn");
const card = (e: Entitlement) => renderToStaticMarkup(<PlanCard e={e} t={t} digits="bn" contactPhone="01700000000" freeLimit={3} />);

test("plan card: free shows the count and Upgrade; ends-soon and expired say Renew", () => {
  const f = card(free());
  expect(f).toContain(t.plan.freeUsed(1, 3));
  expect(f).toContain('href="/upgrade"');
  expect(card(paid(3))).toContain(t.plan.renew);
  expect(card(paid(3))).toContain(t.plan.endsSoonLine(3));
  expect(card(free({ lastPaidEnd: day }))).toContain(t.plan.expiredTitle);
});

test("plan card: suspended shows the reason and the contact number, and no Upgrade link", () => {
  const html = card({ kind: "suspended", reason: "যাচাই চলছে" });
  expect(html).toContain(t.plan.suspendedTitle);
  expect(html).toContain("যাচাই চলছে");
  expect(html).toContain("০১৭০০০০০০০০");
  expect(html).not.toContain(t.plan.upgrade);
});

test("sidebar plan: PDFs left on free, days left on paid", () => {
  expect(renderToStaticMarkup(<SidebarPlan e={free()} t={t} />)).toContain(t.plan.sideFreeLeft(2));
  const p = renderToStaticMarkup(<SidebarPlan e={paid(40)} t={t} />);
  expect(p).toContain(t.plan.sideDaysLeft(40));
  expect(p).not.toContain(t.plan.sideRenew);
});
